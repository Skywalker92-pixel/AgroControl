import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { and, asc, desc, eq, gt, gte, inArray, lte, sql, type SQL } from 'drizzle-orm';
import { withDb, type DbTransaction } from '../db/client';
import { movimientoKardex, producto, stockSaldo, ubicacion, usuario } from '../db/schema';
import { registrarAuditoria } from '../lib/auditoria';
import { obtenerCostoPromedioVigente, registrarMovimientoKardex } from '../lib/kardex';
import { authMiddleware, requireRoles } from '../middleware/auth';
import { AppError } from '../middleware/error-handler';
import { parseJsonBody, parseQueryParams, uuidCustomSchema } from '../middleware/validate';
import { ROLES, type AppContext } from '../types/env';

// ── Schemas ───────────────────────────────────────────────────────────────────
export const consultarStockQuerySchema = z.object({
  producto_id: uuidCustomSchema.optional(),
  productoId: uuidCustomSchema.optional(),
  ubicacion_id: uuidCustomSchema.optional(),
  ubicacionId: uuidCustomSchema.optional(),
  solo_con_stock: z.enum(['true', 'false']).optional(),
});

export const registrarIngresoSchema = z.object({
  producto_id: uuidCustomSchema,
  ubicacion_id: uuidCustomSchema,
  cantidad_base: z.coerce
    .number({ error: 'La cantidad debe ser numérica.' })
    .gt(0, 'La cantidad de ingreso debe ser mayor a cero.'),
  costo_unitario: z.coerce
    .number()
    .min(0, 'El costo unitario no puede ser negativo.')
    .nullable()
    .optional(),
  documento_tipo: z.string().trim().max(30).optional(),
  documento_id: uuidCustomSchema.nullable().optional(),
  motivo: z.string().trim().max(250).nullable().optional(),
  dispositivo_id: uuidCustomSchema.nullable().optional(),
});

export const registrarSalidaSchema = z.object({
  producto_id: uuidCustomSchema,
  ubicacion_id: uuidCustomSchema,
  cantidad_base: z.coerce
    .number({ error: 'La cantidad debe ser numérica.' })
    .gt(0, 'La cantidad de salida debe ser mayor a cero.'),
  documento_tipo: z.string().trim().max(30).optional(),
  documento_id: uuidCustomSchema.nullable().optional(),
  motivo: z.string().trim().max(250).nullable().optional(),
  dispositivo_id: uuidCustomSchema.nullable().optional(),
});

export const registrarMermaSchema = z.object({
  producto_id: uuidCustomSchema,
  ubicacion_id: uuidCustomSchema,
  cantidad_base: z.coerce
    .number({ error: 'La cantidad debe ser numérica.' })
    .gt(0, 'La cantidad de merma/baja debe ser mayor a cero.'),
  motivo: z
    .string({ error: 'El motivo es obligatorio para registrar una merma o baja.' })
    .trim()
    .min(5, 'El motivo de la merma/baja debe tener al menos 5 caracteres.')
    .max(250, 'El motivo no debe exceder 250 caracteres.'),
  documento_tipo: z.string().trim().max(30).optional(),
  dispositivo_id: uuidCustomSchema.nullable().optional(),
});

export const registrarAjusteSchema = z.object({
  producto_id: uuidCustomSchema,
  ubicacion_id: uuidCustomSchema,
  diferencia_base: z.coerce
    .number({ error: 'La diferencia de ajuste debe ser numérica.' })
    .refine((n) => n !== 0, 'La diferencia de ajuste no puede ser cero.'),
  costo_unitario: z.coerce
    .number()
    .min(0, 'El costo unitario no puede ser negativo.')
    .nullable()
    .optional(),
  motivo: z
    .string({ error: 'El motivo es obligatorio para un ajuste de inventario.' })
    .trim()
    .min(3, 'El motivo del ajuste debe tener al menos 3 caracteres.')
    .max(250, 'El motivo no debe exceder 250 caracteres.'),
  dispositivo_id: uuidCustomSchema.nullable().optional(),
});

export const registrarTrasladoSchema = z
  .object({
    producto_id: uuidCustomSchema,
    origen_id: uuidCustomSchema,
    destino_id: uuidCustomSchema,
    cantidad_base: z.coerce
      .number({ error: 'La cantidad debe ser numérica.' })
      .gt(0, 'La cantidad a trasladar debe ser mayor a cero.'),
    documento_tipo: z.string().trim().max(30).optional(),
    documento_id: uuidCustomSchema.nullable().optional(),
    motivo: z
      .string({ error: 'El motivo del traslado es obligatorio.' })
      .trim()
      .min(3, 'El motivo del traslado debe tener al menos 3 caracteres.')
      .max(250, 'El motivo no debe exceder 250 caracteres.'),
    dispositivo_id: uuidCustomSchema.nullable().optional(),
  })
  .refine((d) => d.origen_id !== d.destino_id, {
    message: 'El almacén de origen y destino no pueden ser el mismo.',
    path: ['destino_id'],
  });

export const consultarTrasladosQuerySchema = z.object({
  producto_id: uuidCustomSchema.optional(),
  origen_id: uuidCustomSchema.optional(),
  destino_id: uuidCustomSchema.optional(),
  fecha_desde: z
    .string()
    .trim()
    .refine((v) => !Number.isNaN(Date.parse(v)), 'Fecha inválida.')
    .optional(),
  fecha_hasta: z
    .string()
    .trim()
    .refine((v) => !Number.isNaN(Date.parse(v)), 'Fecha inválida.')
    .optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

interface LockedSaldoRow {
  ubicacion_id: string;
  cantidad_fisica: string | number;
  cantidad_reservada: string | number;
  [key: string]: unknown;
}

async function validarProductoYUbicacionActivos(
  tx: DbTransaction,
  productoId: string,
  ubicacionId: string,
) {
  const [[prod], [ubic]] = await Promise.all([
    tx.select().from(producto).where(eq(producto.id, productoId)).limit(1),
    tx.select().from(ubicacion).where(eq(ubicacion.id, ubicacionId)).limit(1),
  ]);

  if (!prod) {
    throw new AppError(404, `El producto con ID '${productoId}' no existe.`, 'PRODUCTO_NOT_FOUND');
  }
  if (!prod.activo) {
    throw new AppError(400, `El producto '${prod.nombre}' está inactivo.`, 'PRODUCTO_INACTIVE');
  }
  if (!ubic) {
    throw new AppError(
      404,
      `La ubicación con ID '${ubicacionId}' no existe.`,
      'UBICACION_NOT_FOUND',
    );
  }
  if (!ubic.activo) {
    throw new AppError(400, `La ubicación '${ubic.nombre}' está inactiva.`, 'UBICACION_INACTIVE');
  }

  return { prod, ubic };
}

async function lockSingleSaldo(
  tx: DbTransaction,
  productoId: string,
  ubicacionId: string,
): Promise<{ fisicaActual: number; reservadaActual: number; disponibleActual: number }> {
  await tx.execute(sql`
    INSERT INTO stock_saldo (producto_id, ubicacion_id, cantidad_fisica, cantidad_reservada, actualizado_en)
    VALUES (${productoId}::uuid, ${ubicacionId}::uuid, 0, 0, NOW())
    ON CONFLICT (producto_id, ubicacion_id) DO NOTHING
  `);

  const locked = await tx.execute<LockedSaldoRow>(sql`
    SELECT ubicacion_id, cantidad_fisica, cantidad_reservada
    FROM stock_saldo
    WHERE producto_id = ${productoId}::uuid AND ubicacion_id = ${ubicacionId}::uuid
    FOR UPDATE
  `);

  const row = locked.rows[0];
  const fisicaActual = Number(row?.cantidad_fisica ?? 0);
  const reservadaActual = Number(row?.cantidad_reservada ?? 0);
  const disponibleActual = Number((fisicaActual - reservadaActual).toFixed(3));

  return { fisicaActual, reservadaActual, disponibleActual };
}

const consultarStockHandler = async (c: Context<AppContext>) => {
  const query = parseQueryParams(c, consultarStockQuerySchema);
  const productoId = query.producto_id ?? query.productoId;
  const ubicacionId = query.ubicacion_id ?? query.ubicacionId;
  const soloConStock = query.solo_con_stock === 'true';

  const items = await withDb(c.env, async (db) => {
    const conditions: SQL[] = [];
    if (productoId) conditions.push(eq(stockSaldo.productoId, productoId));
    if (ubicacionId) conditions.push(eq(stockSaldo.ubicacionId, ubicacionId));
    if (soloConStock) conditions.push(gt(stockSaldo.cantidadFisica, '0'));

    const rows = await db
      .select({
        saldo: stockSaldo,
        prod: {
          id: producto.id,
          codigo_interno: producto.codigoInterno,
          nombre: producto.nombre,
          unidad_base: producto.unidadBase,
          activo: producto.activo,
        },
        ubic: {
          id: ubicacion.id,
          codigo: ubicacion.codigo,
          nombre: ubicacion.nombre,
          tipo: ubicacion.tipo,
          activo: ubicacion.activo,
        },
      })
      .from(stockSaldo)
      .innerJoin(producto, eq(stockSaldo.productoId, producto.id))
      .innerJoin(ubicacion, eq(stockSaldo.ubicacionId, ubicacion.id))
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(asc(ubicacion.nombre), asc(producto.nombre));

    return rows.map(({ saldo, prod, ubic }) => {
      const fisica = Number(saldo.cantidadFisica);
      const reservada = Number(saldo.cantidadReservada);
      return {
        producto: prod,
        ubicacion: ubic,
        cantidad_fisica: fisica,
        cantidad_reservada: reservada,
        cantidad_disponible: Number((fisica - reservada).toFixed(3)),
        actualizado_en: saldo.actualizadoEn,
      };
    });
  });

  return c.json(items);
};

export const stockRoutes = new Hono<AppContext>();
stockRoutes.use('*', authMiddleware);
stockRoutes.get('/', consultarStockHandler);

export const inventarioRoutes = new Hono<AppContext>();
inventarioRoutes.use('*', authMiddleware);

const inventarioWriteRoles = requireRoles(
  ROLES.ADMINISTRADOR_PROPIETARIO,
  ROLES.ADMINISTRADOR_SECUNDARIO,
  ROLES.OPERADOR_ALMACEN,
);

// GET /api/inventario/stock
inventarioRoutes.get('/stock', consultarStockHandler);

// POST /api/inventario/ingreso
inventarioRoutes.post('/ingreso', inventarioWriteRoles, async (c) => {
  const actor = c.get('user')!;
  const clientIp = c.get('clientIp') ?? '127.0.0.1';
  const dto = await parseJsonBody(c, registrarIngresoSchema);

  const result = await withDb(c.env, async (db) => {
    return db.transaction(async (tx) => {
      await validarProductoYUbicacionActivos(tx, dto.producto_id, dto.ubicacion_id);

      const { fisicaActual, reservadaActual } = await lockSingleSaldo(
        tx,
        dto.producto_id,
        dto.ubicacion_id,
      );

      const nuevaFisica = Number((fisicaActual + dto.cantidad_base).toFixed(3));

      await tx.execute(sql`
        UPDATE stock_saldo
        SET cantidad_fisica = ${nuevaFisica}::numeric,
            actualizado_en = NOW()
        WHERE producto_id = ${dto.producto_id}::uuid AND ubicacion_id = ${dto.ubicacion_id}::uuid
      `);

      const movimiento = await registrarMovimientoKardex(tx, {
        producto_id: dto.producto_id,
        ubicacion_id: dto.ubicacion_id,
        tipo: 'ENTRADA',
        cantidad_base: dto.cantidad_base,
        costo_unitario: dto.costo_unitario,
        documento_tipo: dto.documento_tipo ?? 'INGRESO_MANUAL',
        documento_id: dto.documento_id ?? null,
        motivo: dto.motivo ?? null,
        usuario_id: actor.id,
        dispositivo_id: dto.dispositivo_id ?? null,
      });

      await registrarAuditoria(tx, {
        entidad: 'stock_saldo',
        registroId: movimiento.id,
        accion: 'UPDATE',
        usuarioId: actor.id,
        ipOrigen: clientIp,
        valorAnterior: { cantidad_fisica: fisicaActual },
        valorNuevo: {
          producto_id: dto.producto_id,
          ubicacion_id: dto.ubicacion_id,
          cantidad_fisica: nuevaFisica,
          tipo_operacion: 'ENTRADA',
        },
      });

      return {
        mensaje: 'Ingreso registrado correctamente en inventario y Kárdex',
        movimiento_id: movimiento.id,
        saldo: {
          producto_id: dto.producto_id,
          ubicacion_id: dto.ubicacion_id,
          cantidad_fisica: nuevaFisica,
          cantidad_reservada: reservadaActual,
          cantidad_disponible: Number((nuevaFisica - reservadaActual).toFixed(3)),
        },
      };
    });
  });

  return c.json(result, 201);
});

// POST /api/inventario/salida
inventarioRoutes.post('/salida', inventarioWriteRoles, async (c) => {
  const actor = c.get('user')!;
  const clientIp = c.get('clientIp') ?? '127.0.0.1';
  const dto = await parseJsonBody(c, registrarSalidaSchema);

  const result = await withDb(c.env, async (db) => {
    return db.transaction(async (tx) => {
      await validarProductoYUbicacionActivos(tx, dto.producto_id, dto.ubicacion_id);

      const { fisicaActual, reservadaActual, disponibleActual } = await lockSingleSaldo(
        tx,
        dto.producto_id,
        dto.ubicacion_id,
      );

      if (dto.cantidad_base > disponibleActual) {
        throw new AppError(
          400,
          `Stock insuficiente para realizar la salida. Disponible: ${disponibleActual}, Solicitado: ${dto.cantidad_base}`,
          'INSUFFICIENT_STOCK',
        );
      }

      const nuevaFisica = Number((fisicaActual - dto.cantidad_base).toFixed(3));
      if (nuevaFisica < 0) {
        throw new AppError(
          400,
          'El stock físico no puede quedar en negativo.',
          'NEGATIVE_STOCK',
        );
      }

      const costoVigente = await obtenerCostoPromedioVigente(
        tx,
        dto.producto_id,
        dto.ubicacion_id,
      );

      await tx.execute(sql`
        UPDATE stock_saldo
        SET cantidad_fisica = ${nuevaFisica}::numeric,
            actualizado_en = NOW()
        WHERE producto_id = ${dto.producto_id}::uuid AND ubicacion_id = ${dto.ubicacion_id}::uuid
      `);

      const movimiento = await registrarMovimientoKardex(tx, {
        producto_id: dto.producto_id,
        ubicacion_id: dto.ubicacion_id,
        tipo: 'SALIDA',
        cantidad_base: -dto.cantidad_base,
        costo_unitario: costoVigente,
        documento_tipo: dto.documento_tipo ?? 'SALIDA_MANUAL',
        documento_id: dto.documento_id ?? null,
        motivo: dto.motivo ?? null,
        usuario_id: actor.id,
        dispositivo_id: dto.dispositivo_id ?? null,
      });

      await registrarAuditoria(tx, {
        entidad: 'stock_saldo',
        registroId: movimiento.id,
        accion: 'UPDATE',
        usuarioId: actor.id,
        ipOrigen: clientIp,
        valorAnterior: { cantidad_fisica: fisicaActual },
        valorNuevo: {
          producto_id: dto.producto_id,
          ubicacion_id: dto.ubicacion_id,
          cantidad_fisica: nuevaFisica,
          tipo_operacion: 'SALIDA',
        },
      });

      return {
        mensaje: 'Salida registrada correctamente en inventario y Kárdex',
        movimiento_id: movimiento.id,
        saldo: {
          producto_id: dto.producto_id,
          ubicacion_id: dto.ubicacion_id,
          cantidad_fisica: nuevaFisica,
          cantidad_reservada: reservadaActual,
          cantidad_disponible: Number((nuevaFisica - reservadaActual).toFixed(3)),
        },
      };
    });
  });

  return c.json(result, 201);
});

// POST /api/inventario/ajuste
inventarioRoutes.post('/ajuste', inventarioWriteRoles, async (c) => {
  const actor = c.get('user')!;
  const clientIp = c.get('clientIp') ?? '127.0.0.1';
  const dto = await parseJsonBody(c, registrarAjusteSchema);

  const result = await withDb(c.env, async (db) => {
    return db.transaction(async (tx) => {
      await validarProductoYUbicacionActivos(tx, dto.producto_id, dto.ubicacion_id);

      const { fisicaActual, reservadaActual, disponibleActual } = await lockSingleSaldo(
        tx,
        dto.producto_id,
        dto.ubicacion_id,
      );

      if (dto.diferencia_base < 0 && Math.abs(dto.diferencia_base) > disponibleActual) {
        throw new AppError(
          400,
          `No se puede reducir el stock en ${Math.abs(dto.diferencia_base)} unidades porque el saldo disponible es ${disponibleActual}.`,
          'INSUFFICIENT_STOCK',
        );
      }

      const nuevaFisica = Number((fisicaActual + dto.diferencia_base).toFixed(3));
      if (nuevaFisica < 0) {
        throw new AppError(
          400,
          'El stock físico resultante del ajuste no puede ser negativo.',
          'NEGATIVE_STOCK',
        );
      }

      await tx.execute(sql`
        UPDATE stock_saldo
        SET cantidad_fisica = ${nuevaFisica}::numeric,
            actualizado_en = NOW()
        WHERE producto_id = ${dto.producto_id}::uuid AND ubicacion_id = ${dto.ubicacion_id}::uuid
      `);

      const movimiento = await registrarMovimientoKardex(tx, {
        producto_id: dto.producto_id,
        ubicacion_id: dto.ubicacion_id,
        tipo: 'AJUSTE',
        cantidad_base: dto.diferencia_base,
        costo_unitario: dto.costo_unitario,
        documento_tipo: 'AJUSTE_INVENTARIO',
        motivo: dto.motivo.trim(),
        usuario_id: actor.id,
        dispositivo_id: dto.dispositivo_id ?? null,
      });

      await registrarAuditoria(tx, {
        entidad: 'stock_saldo',
        registroId: movimiento.id,
        accion: 'AJUSTE',
        usuarioId: actor.id,
        ipOrigen: clientIp,
        valorAnterior: { cantidad_fisica: fisicaActual },
        valorNuevo: {
          producto_id: dto.producto_id,
          ubicacion_id: dto.ubicacion_id,
          cantidad_fisica: nuevaFisica,
          diferencia: dto.diferencia_base,
          motivo: dto.motivo.trim(),
        },
      });

      return {
        mensaje: 'Ajuste de inventario registrado correctamente',
        movimiento_id: movimiento.id,
        saldo: {
          producto_id: dto.producto_id,
          ubicacion_id: dto.ubicacion_id,
          cantidad_fisica: nuevaFisica,
          cantidad_reservada: reservadaActual,
          cantidad_disponible: Number((nuevaFisica - reservadaActual).toFixed(3)),
        },
      };
    });
  });

  return c.json(result, 201);
});

// POST /api/inventario/merma (RF-041: Mermas, daños o bajas de inventario)
inventarioRoutes.post('/merma', inventarioWriteRoles, async (c) => {
  const actor = c.get('user')!;
  const clientIp = c.get('clientIp') ?? '127.0.0.1';
  const dto = await parseJsonBody(c, registrarMermaSchema);

  const result = await withDb(c.env, async (db) => {
    return db.transaction(async (tx) => {
      await validarProductoYUbicacionActivos(tx, dto.producto_id, dto.ubicacion_id);

      const locked = await tx.execute<LockedSaldoRow>(sql`
        SELECT ubicacion_id, cantidad_fisica, cantidad_reservada
        FROM stock_saldo
        WHERE producto_id = ${dto.producto_id}::uuid AND ubicacion_id = ${dto.ubicacion_id}::uuid
        FOR UPDATE
      `);

      if (locked.rows.length === 0) {
        throw new AppError(
          400,
          'No existe stock disponible para registrar la merma/baja en esta ubicación.',
          'INSUFFICIENT_STOCK',
        );
      }

      const fisicaActual = Number(locked.rows[0].cantidad_fisica);
      const reservadaActual = Number(locked.rows[0].cantidad_reservada);
      const disponibleActual = Number((fisicaActual - reservadaActual).toFixed(3));

      if (dto.cantidad_base > disponibleActual) {
        throw new AppError(
          400,
          `Stock disponible insuficiente para merma/baja. Disponible: ${disponibleActual}, Solicitado: ${dto.cantidad_base}`,
          'INSUFFICIENT_STOCK',
        );
      }

      const nuevaFisica = Number((fisicaActual - dto.cantidad_base).toFixed(3));

      await tx.execute(sql`
        UPDATE stock_saldo
        SET cantidad_fisica = ${nuevaFisica}::numeric,
            actualizado_en = NOW()
        WHERE producto_id = ${dto.producto_id}::uuid AND ubicacion_id = ${dto.ubicacion_id}::uuid
      `);

      const movimiento = await registrarMovimientoKardex(tx, {
        producto_id: dto.producto_id,
        ubicacion_id: dto.ubicacion_id,
        tipo: 'MERMA_BAJA',
        cantidad_base: -dto.cantidad_base,
        documento_tipo: dto.documento_tipo ?? 'ACTA_MERMA_BAJA',
        motivo: dto.motivo.trim(),
        usuario_id: actor.id,
        dispositivo_id: dto.dispositivo_id ?? null,
      });

      await registrarAuditoria(tx, {
        entidad: 'stock_saldo',
        registroId: movimiento.id,
        accion: 'MERMA_BAJA',
        usuarioId: actor.id,
        ipOrigen: clientIp,
        valorAnterior: { cantidad_fisica: fisicaActual },
        valorNuevo: {
          producto_id: dto.producto_id,
          ubicacion_id: dto.ubicacion_id,
          cantidad_fisica: nuevaFisica,
          cantidad_merma: dto.cantidad_base,
          motivo: dto.motivo.trim(),
        },
      });

      return {
        mensaje: 'Merma / baja de inventario registrada correctamente',
        movimiento_id: movimiento.id,
        saldo: {
          producto_id: dto.producto_id,
          ubicacion_id: dto.ubicacion_id,
          cantidad_fisica: nuevaFisica,
          cantidad_reservada: reservadaActual,
          cantidad_disponible: Number((nuevaFisica - reservadaActual).toFixed(3)),
        },
      };
    });
  });

  return c.json(result, 201);
});

// POST /api/inventario/traslado (FOR UPDATE ordenado + transferencia de costo_unitario real)
inventarioRoutes.post('/traslado', inventarioWriteRoles, async (c) => {
  const actor = c.get('user')!;
  const clientIp = c.get('clientIp') ?? '127.0.0.1';
  const dto = await parseJsonBody(c, registrarTrasladoSchema);

  const [primeraUbicacion, segundaUbicacion] = [dto.origen_id, dto.destino_id].sort();

  const result = await withDb(c.env, async (db) => {
    return db.transaction(async (tx) => {
      const [{ ubic: origen }, { ubic: destino }] = await Promise.all([
        validarProductoYUbicacionActivos(tx, dto.producto_id, dto.origen_id),
        validarProductoYUbicacionActivos(tx, dto.producto_id, dto.destino_id),
      ]);

      if (origen.tipo === 'BODEGA_MOVIL' || destino.tipo === 'BODEGA_MOVIL') {
        throw new AppError(
          400,
          'Los traslados físicos de almacén no permiten ubicaciones de tipo BODEGA_MOVIL.',
          'INVALID_TRANSFER_LOCATION',
        );
      }

      // Asegurar filas en orden determinista para evitar deadlocks
      await tx.execute(sql`
        INSERT INTO stock_saldo (producto_id, ubicacion_id, cantidad_fisica, cantidad_reservada, actualizado_en)
        VALUES (${dto.producto_id}::uuid, ${primeraUbicacion}::uuid, 0, 0, NOW())
        ON CONFLICT (producto_id, ubicacion_id) DO NOTHING
      `);
      await tx.execute(sql`
        INSERT INTO stock_saldo (producto_id, ubicacion_id, cantidad_fisica, cantidad_reservada, actualizado_en)
        VALUES (${dto.producto_id}::uuid, ${segundaUbicacion}::uuid, 0, 0, NOW())
        ON CONFLICT (producto_id, ubicacion_id) DO NOTHING
      `);

      // Bloqueo pesimista ordenado (FOR UPDATE)
      const locked = await tx.execute<LockedSaldoRow>(sql`
        SELECT ubicacion_id, cantidad_fisica, cantidad_reservada
        FROM stock_saldo
        WHERE producto_id = ${dto.producto_id}::uuid
          AND ubicacion_id IN (${dto.origen_id}::uuid, ${dto.destino_id}::uuid)
        ORDER BY ubicacion_id ASC
        FOR UPDATE
      `);

      const saldoOrigen = locked.rows.find((r) => r.ubicacion_id === dto.origen_id);
      const saldoDestino = locked.rows.find((r) => r.ubicacion_id === dto.destino_id);

      if (!saldoOrigen || !saldoDestino) {
        throw new AppError(500, 'Error al bloquear saldos para el traslado.', 'LOCK_FAILED');
      }

      const fisicaOrigen = Number(saldoOrigen.cantidad_fisica);
      const reservadaOrigen = Number(saldoOrigen.cantidad_reservada);
      const disponibleOrigen = Number((fisicaOrigen - reservadaOrigen).toFixed(3));

      const fisicaDestino = Number(saldoDestino.cantidad_fisica);
      const reservadaDestino = Number(saldoDestino.cantidad_reservada);

      if (dto.cantidad_base > disponibleOrigen) {
        throw new AppError(
          400,
          `Stock disponible insuficiente en el almacén de origen. Disponible: ${disponibleOrigen}, Solicitado para traslado: ${dto.cantidad_base}`,
          'INSUFFICIENT_STOCK',
        );
      }

      // Calcular costo promedio real vigente en origen ANTES del traslado para transferirlo al destino
      const costoTransferido = await obtenerCostoPromedioVigente(
        tx,
        dto.producto_id,
        dto.origen_id,
      );

      const nuevaFisicaOrigen = Number((fisicaOrigen - dto.cantidad_base).toFixed(3));
      const nuevaFisicaDestino = Number((fisicaDestino + dto.cantidad_base).toFixed(3));

      await tx.execute(sql`
        UPDATE stock_saldo
        SET cantidad_fisica = ${nuevaFisicaOrigen}::numeric,
            actualizado_en = NOW()
        WHERE producto_id = ${dto.producto_id}::uuid AND ubicacion_id = ${dto.origen_id}::uuid
      `);

      await tx.execute(sql`
        UPDATE stock_saldo
        SET cantidad_fisica = ${nuevaFisicaDestino}::numeric,
            actualizado_en = NOW()
        WHERE producto_id = ${dto.producto_id}::uuid AND ubicacion_id = ${dto.destino_id}::uuid
      `);

      const salidaId = crypto.randomUUID();
      const entradaId = crypto.randomUUID();
      const fechaOperacion = new Date();
      const docTipo = dto.documento_tipo ?? 'GUIA_TRASLADO_INTERNO';

      await registrarMovimientoKardex(tx, {
        id: salidaId,
        producto_id: dto.producto_id,
        ubicacion_id: dto.origen_id,
        tipo: 'TRASLADO_SALIDA',
        cantidad_base: -dto.cantidad_base,
        costo_unitario: costoTransferido,
        documento_tipo: docTipo,
        documento_id: dto.documento_id ?? null,
        motivo: dto.motivo.trim(),
        usuario_id: actor.id,
        dispositivo_id: dto.dispositivo_id ?? null,
        fecha_operacion: fechaOperacion,
      });

      await registrarMovimientoKardex(tx, {
        id: entradaId,
        producto_id: dto.producto_id,
        ubicacion_id: dto.destino_id,
        tipo: 'TRASLADO_ENTRADA',
        cantidad_base: dto.cantidad_base,
        costo_unitario: costoTransferido,
        documento_tipo: docTipo,
        documento_id: dto.documento_id ?? null,
        movimiento_ref_id: salidaId,
        motivo: dto.motivo.trim(),
        usuario_id: actor.id,
        dispositivo_id: dto.dispositivo_id ?? null,
        fecha_operacion: fechaOperacion,
      });

      await registrarAuditoria(tx, {
        entidad: 'traslado',
        registroId: salidaId,
        accion: 'INSERT',
        usuarioId: actor.id,
        ipOrigen: clientIp,
        valorNuevo: {
          traslado_id: salidaId,
          movimiento_salida_id: salidaId,
          movimiento_entrada_id: entradaId,
          producto_id: dto.producto_id,
          origen_id: dto.origen_id,
          destino_id: dto.destino_id,
          cantidad_base: dto.cantidad_base,
          costo_unitario: costoTransferido,
          motivo: dto.motivo.trim(),
        },
      });

      return {
        mensaje: 'Traslado entre almacenes ejecutado exitosamente',
        traslado_id: salidaId,
        movimiento_salida_id: salidaId,
        movimiento_entrada_id: entradaId,
        producto_id: dto.producto_id,
        cantidad_base: dto.cantidad_base,
        costo_unitario_transferido: costoTransferido,
        origen: {
          id: dto.origen_id,
          cantidad_fisica: nuevaFisicaOrigen,
          cantidad_disponible: Number((nuevaFisicaOrigen - reservadaOrigen).toFixed(3)),
        },
        destino: {
          id: dto.destino_id,
          cantidad_fisica: nuevaFisicaDestino,
          cantidad_disponible: Number((nuevaFisicaDestino - reservadaDestino).toFixed(3)),
        },
        delta_global: 0,
      };
    });
  });

  return c.json(result, 201);
});

// GET /api/inventario/traslados
inventarioRoutes.get('/traslados', async (c) => {
  const query = parseQueryParams(c, consultarTrasladosQuerySchema);
  const offset = (query.page - 1) * query.limit;

  const result = await withDb(c.env, async (db) => {
    const conditions: SQL[] = [eq(movimientoKardex.tipo, 'TRASLADO_SALIDA')];
    if (query.producto_id) conditions.push(eq(movimientoKardex.productoId, query.producto_id));
    if (query.origen_id) conditions.push(eq(movimientoKardex.ubicacionId, query.origen_id));
    if (query.fecha_desde) {
      conditions.push(gte(movimientoKardex.fechaOperacion, new Date(query.fecha_desde)));
    }
    if (query.fecha_hasta) {
      const end = /^\d{4}-\d{2}-\d{2}$/.test(query.fecha_hasta)
        ? new Date(`${query.fecha_hasta}T23:59:59.999Z`)
        : new Date(query.fecha_hasta);
      conditions.push(lte(movimientoKardex.fechaOperacion, end));
    }
    if (query.destino_id) {
      conditions.push(sql`EXISTS (
        SELECT 1 FROM movimiento_kardex mk_in
        WHERE mk_in.movimiento_ref_id = ${movimientoKardex.id}
          AND mk_in.ubicacion_id = ${query.destino_id}::uuid
      )`);
    }

    const whereClause = and(...conditions);

    const [[{ total }], salidas] = await Promise.all([
      db
        .select({ total: sql<number>`count(*)::int` })
        .from(movimientoKardex)
        .where(whereClause),
      db
        .select({
          mov: movimientoKardex,
          prod: {
            id: producto.id,
            codigo_interno: producto.codigoInterno,
            nombre: producto.nombre,
            unidad_base: producto.unidadBase,
          },
          origen: {
            id: ubicacion.id,
            codigo: ubicacion.codigo,
            nombre: ubicacion.nombre,
            tipo: ubicacion.tipo,
          },
          usr: {
            id: usuario.id,
            username: usuario.username,
            nombre_completo: usuario.nombreCompleto,
          },
        })
        .from(movimientoKardex)
        .innerJoin(producto, eq(movimientoKardex.productoId, producto.id))
        .innerJoin(ubicacion, eq(movimientoKardex.ubicacionId, ubicacion.id))
        .innerJoin(usuario, eq(movimientoKardex.usuarioId, usuario.id))
        .where(whereClause)
        .orderBy(desc(movimientoKardex.fechaOperacion))
        .limit(query.limit)
        .offset(offset),
    ]);

    if (salidas.length === 0) {
      return {
        total: Number(total ?? 0),
        pagina: query.page,
        limite: query.limit,
        total_paginas: 1,
        items: [],
      };
    }

    const salidaIds = salidas.map((s) => s.mov.id);
    const entradas = await db
      .select({
        id: movimientoKardex.id,
        refId: movimientoKardex.movimientoRefId,
        dest: {
          id: ubicacion.id,
          codigo: ubicacion.codigo,
          nombre: ubicacion.nombre,
          tipo: ubicacion.tipo,
        },
      })
      .from(movimientoKardex)
      .innerJoin(ubicacion, eq(movimientoKardex.ubicacionId, ubicacion.id))
      .where(
        and(
          eq(movimientoKardex.tipo, 'TRASLADO_ENTRADA'),
          inArray(movimientoKardex.movimientoRefId, salidaIds),
        ),
      );

    const entradaBySalida = new Map(entradas.map((e) => [e.refId!, e]));

    return {
      total: Number(total ?? 0),
      pagina: query.page,
      limite: query.limit,
      total_paginas: Math.max(1, Math.ceil(Number(total ?? 0) / query.limit)),
      items: salidas.map(({ mov, prod, origen, usr }) => {
        const entrada = entradaBySalida.get(mov.id);
        return {
          id: mov.id,
          fecha_operacion: mov.fechaOperacion,
          producto: prod,
          origen,
          destino: entrada ? entrada.dest : null,
          cantidad_base: Math.abs(Number(mov.cantidadBase)),
          costo_unitario: mov.costoUnitario !== null ? Number(mov.costoUnitario) : null,
          motivo: mov.motivo,
          documento_tipo: mov.documentoTipo,
          documento_id: mov.documentoId,
          usuario: usr,
          movimiento_salida_id: mov.id,
          movimiento_entrada_id: entrada ? entrada.id : null,
        };
      }),
    };
  });

  c.header('X-Total-Count', String(result.total));
  return c.json(result);
});
