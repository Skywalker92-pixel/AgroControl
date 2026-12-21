import { Hono } from 'hono';
import { z } from 'zod';
import { and, desc, eq, gte, ilike, lte, or, sql } from 'drizzle-orm';
import { withDb, type DbClient, type DbTransaction } from '../db/client';
import {
  cliente,
  listaPrecio,
  movimientoKardex,
  precioProducto,
  presentacion,
  producto,
  proforma,
  proformaDetalle,
  ubicacion,
  usuario,
} from '../db/schema';
import { authMiddleware, requireRoles } from '../middleware/auth';
import { AppError } from '../middleware/error-handler';
import {
  parseJsonBody,
  parseQueryParams,
  parseUuidParam,
  uuidCustomSchema,
} from '../middleware/validate';
import { registrarAuditoria } from '../lib/auditoria';
import { ROLES, type AppContext, type AuthUser, type RolUsuario } from '../types/env';

export const ESTADOS_PROFORMA = [
  'BORRADOR',
  'RESERVADO',
  'PREPARADO',
  'DESPACHADO',
  'ANULADO',
] as const;

export type EstadoProforma = (typeof ESTADOS_PROFORMA)[number];

export const crearProformaItemSchema = z.object({
  producto_id: uuidCustomSchema,
  presentacion_id: uuidCustomSchema.optional().nullable(),
  cantidad_presentacion: z.coerce.number().min(0).optional().default(0),
  unidades_sueltas: z.coerce.number().min(0).optional().default(0),
  cantidad_total_base: z.coerce.number().min(0).optional(),
});

export const crearProformaSchema = z.object({
  cliente_id: uuidCustomSchema,
  ubicacion_id: uuidCustomSchema,
  estado_inicial: z.enum(['BORRADOR', 'RESERVADO']).optional().default('BORRADOR'),
  observaciones: z.string().trim().max(500).optional().nullable(),
  items: z.array(crearProformaItemSchema).min(1, 'Debe incluir al menos un producto en la proforma.'),
});

export const cambiarEstadoProformaSchema = z.object({
  nuevo_estado: z.enum(ESTADOS_PROFORMA),
  motivo: z.string().trim().max(300).optional().nullable(),
});

export const anularDespachadaSchema = z.object({
  motivo: z
    .string()
    .trim()
    .min(10, 'El motivo de anulación administrativa debe tener al menos 10 caracteres.')
    .max(300),
});

const consultarProformasQuerySchema = z.object({
  cliente_id: uuidCustomSchema.optional(),
  ubicacion_id: uuidCustomSchema.optional(),
  estado: z.enum(ESTADOS_PROFORMA).optional(),
  busqueda: z.string().trim().optional(),
  fecha_desde: z.string().trim().optional(),
  fecha_hasta: z.string().trim().optional(),
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(100).optional().default(50),
});

/**
 * Valida la máquina de estados estricta de proforma (RF-067, RF-068).
 */
export function validarTransicionEstado(actual: EstadoProforma, nuevo: EstadoProforma): void {
  const permitidas: Record<EstadoProforma, EstadoProforma[]> = {
    BORRADOR: ['RESERVADO', 'ANULADO'],
    RESERVADO: ['PREPARADO', 'DESPACHADO', 'ANULADO'],
    PREPARADO: ['DESPACHADO', 'ANULADO'],
    DESPACHADO: [],
    ANULADO: [],
  };

  if (!(permitidas[actual] ?? []).includes(nuevo)) {
    throw new AppError(
      400,
      `Transición no permitida: no se puede pasar una proforma de '${actual}' a '${nuevo}'.`,
      'INVALID_STATE_TRANSITION',
    );
  }
}

/**
 * Valida permisos RBAC por transición de estado.
 */
export function validarPermisoRolDespacho(nuevoEstado: EstadoProforma, rol: RolUsuario): void {
  if (nuevoEstado === 'PREPARADO' || nuevoEstado === 'DESPACHADO') {
    const autorizados: RolUsuario[] = [
      ROLES.ADMINISTRADOR_PROPIETARIO,
      ROLES.ADMINISTRADOR_SECUNDARIO,
      ROLES.OPERADOR_ALMACEN,
    ];
    if (!autorizados.includes(rol)) {
      throw new AppError(
        403,
        `El rol '${rol}' no tiene permisos para cambiar el estado a '${nuevoEstado}'.`,
        'FORBIDDEN',
      );
    }
  }
}

/**
 * Protección anti-IDOR (RNF-009): un VENDEDOR solo puede ver/modificar sus propias proformas.
 */
export function validarPropiedadProforma(creadoPor: string, user: AuthUser): void {
  if (user.rol === ROLES.VENDEDOR && creadoPor !== user.id) {
    throw new AppError(
      403,
      'No tiene permisos para acceder o modificar una proforma creada por otro vendedor.',
      'IDOR_FORBIDDEN',
    );
  }
}

type SaldoBloqueadoRow = {
  producto_id: string;
  ubicacion_id: string;
  cantidad_fisica: string | number;
  cantidad_reservada: string | number;
};

/**
 * Calcula el costo promedio ponderado vigente sin cargar el historial completo en memoria (RNF-017).
 */
async function obtenerCostoPromedioVigente(
  tx: DbTransaction,
  productoId: string,
  ubicacionId: string,
): Promise<number> {
  const res = await tx.execute<{ costo_promedio: string | null }>(sql`
    SELECT
      CASE
        WHEN COALESCE(SUM(cantidad_base), 0) > 0
        THEN ROUND(COALESCE(SUM(cantidad_base * COALESCE(costo_unitario, 0)), 0) / SUM(cantidad_base), 4)
        ELSE 0
      END AS costo_promedio
    FROM movimiento_kardex
    WHERE producto_id = ${productoId}::uuid
      AND ubicacion_id = ${ubicacionId}::uuid
      AND cantidad_base > 0
      AND costo_unitario IS NOT NULL
  `);

  const raw = res.rows[0]?.costo_promedio;
  const parsed = raw ? Number(raw) : 0;
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

async function obtenerProformaDetallada(
  executor: DbClient | DbTransaction,
  proformaId: string,
) {
  const [header] = await executor
    .select({
      proforma,
      cliente,
      listaPrecio,
      ubicacion,
      usuario: {
        id: usuario.id,
        username: usuario.username,
        nombre_completo: usuario.nombreCompleto,
      },
    })
    .from(proforma)
    .innerJoin(cliente, eq(proforma.clienteId, cliente.id))
    .innerJoin(listaPrecio, eq(proforma.listaPrecioId, listaPrecio.id))
    .innerJoin(ubicacion, eq(proforma.ubicacionId, ubicacion.id))
    .innerJoin(usuario, eq(proforma.creadoPor, usuario.id))
    .where(eq(proforma.id, proformaId))
    .limit(1);

  if (!header) {
    throw new AppError(404, `Proforma con ID '${proformaId}' no encontrada.`, 'PROFORMA_NOT_FOUND');
  }

  const detalles = await executor
    .select({
      detalle: proformaDetalle,
      producto,
      presentacion,
    })
    .from(proformaDetalle)
    .innerJoin(producto, eq(proformaDetalle.productoId, producto.id))
    .leftJoin(presentacion, eq(proformaDetalle.presentacionId, presentacion.id))
    .where(eq(proformaDetalle.proformaId, proformaId));

  return {
    id: header.proforma.id,
    numero: header.proforma.numero,
    cliente_id: header.proforma.clienteId,
    lista_precio_id: header.proforma.listaPrecioId,
    ubicacion_id: header.proforma.ubicacionId,
    estado: header.proforma.estado,
    subtotal: Number(header.proforma.subtotal),
    igv: Number(header.proforma.igv),
    total: Number(header.proforma.total),
    observaciones: header.proforma.observaciones,
    creado_por: header.proforma.creadoPor,
    creado_en: header.proforma.creadoEn,
    actualizado_en: header.proforma.actualizadoEn,
    cliente: {
      id: header.cliente.id,
      tipo_documento: header.cliente.tipoDocumento,
      numero_documento: header.cliente.numeroDocumento,
      razon_social: header.cliente.razonSocial,
      direccion: header.cliente.direccion,
      telefono: header.cliente.telefono,
      email: header.cliente.email,
    },
    lista_precio: {
      id: header.listaPrecio.id,
      codigo: header.listaPrecio.codigo,
      nombre: header.listaPrecio.nombre,
    },
    ubicacion: {
      id: header.ubicacion.id,
      codigo: header.ubicacion.codigo,
      nombre: header.ubicacion.nombre,
      tipo: header.ubicacion.tipo,
    },
    usuario: header.usuario,
    proforma_detalle: detalles.map((d) => ({
      id: d.detalle.id,
      proforma_id: d.detalle.proformaId,
      producto_id: d.detalle.productoId,
      presentacion_id: d.detalle.presentacionId,
      cantidad_presentacion: Number(d.detalle.cantidadPresentacion),
      cantidad_unidades_sueltas: Number(d.detalle.cantidadUnidadesSueltas),
      cantidad_total_base: Number(d.detalle.cantidadTotalBase),
      precio_unitario_base: Number(d.detalle.precioUnitarioBase),
      subtotal: Number(d.detalle.subtotal),
      producto: {
        id: d.producto.id,
        codigo_interno: d.producto.codigoInterno,
        nombre: d.producto.nombre,
        unidad_base: d.producto.unidadBase,
      },
      presentacion: d.presentacion
        ? {
            id: d.presentacion.id,
            nombre: d.presentacion.nombre,
            factor: Number(d.presentacion.factor),
          }
        : null,
    })),
  };
}

/**
 * Ordena detalles por producto_id ASC para bloquear filas en orden determinista y evitar deadlocks.
 */
function ordenarDetallesParaBloqueo<T extends { productoId: string }>(items: T[]): T[] {
  return [...items].sort((a, b) => a.productoId.localeCompare(b.productoId));
}

async function ejecutarReservaStock(
  tx: DbTransaction,
  proformaId: string,
  ubicacionId: string,
  detalles: Array<{ productoId: string; cantidadTotalBase: string; productoNombre: string }>,
) {
  for (const item of ordenarDetallesParaBloqueo(detalles)) {
    const cantidadBase = Number(item.cantidadTotalBase);

    await tx.execute(sql`
      INSERT INTO stock_saldo (producto_id, ubicacion_id, cantidad_fisica, cantidad_reservada, actualizado_en)
      VALUES (${item.productoId}::uuid, ${ubicacionId}::uuid, 0, 0, NOW())
      ON CONFLICT (producto_id, ubicacion_id) DO NOTHING
    `);

    const saldoRes = await tx.execute<SaldoBloqueadoRow>(sql`
      SELECT producto_id, ubicacion_id, cantidad_fisica, cantidad_reservada
      FROM stock_saldo
      WHERE producto_id = ${item.productoId}::uuid AND ubicacion_id = ${ubicacionId}::uuid
      FOR UPDATE
    `);

    const saldo = saldoRes.rows[0];
    const fisica = Number(saldo.cantidad_fisica);
    const reservada = Number(saldo.cantidad_reservada);
    const disponible = Number((fisica - reservada).toFixed(3));

    if (cantidadBase > disponible) {
      throw new AppError(
        400,
        `Stock insuficiente para reservar '${item.productoNombre}'. Disponible: ${disponible}, Solicitado: ${cantidadBase}.`,
        'INSUFFICIENT_STOCK',
      );
    }

    const nuevaReservada = Number((reservada + cantidadBase).toFixed(3));
    await tx.execute(sql`
      UPDATE stock_saldo
      SET cantidad_reservada = ${nuevaReservada}::numeric, actualizado_en = NOW()
      WHERE producto_id = ${item.productoId}::uuid AND ubicacion_id = ${ubicacionId}::uuid
    `);
  }

  await tx.update(proforma).set({ estado: 'RESERVADO' }).where(eq(proforma.id, proformaId));
}

async function ejecutarDespachoStock(
  tx: DbTransaction,
  proformaId: string,
  numeroProforma: string,
  ubicacionId: string,
  detalles: Array<{ productoId: string; cantidadTotalBase: string; productoNombre: string }>,
  usuarioId: string,
) {
  for (const item of ordenarDetallesParaBloqueo(detalles)) {
    const cantidadBase = Number(item.cantidadTotalBase);

    const saldoRes = await tx.execute<SaldoBloqueadoRow>(sql`
      SELECT producto_id, ubicacion_id, cantidad_fisica, cantidad_reservada
      FROM stock_saldo
      WHERE producto_id = ${item.productoId}::uuid AND ubicacion_id = ${ubicacionId}::uuid
      FOR UPDATE
    `);

    const saldo = saldoRes.rows[0];
    if (!saldo) {
      throw new AppError(
        400,
        `No existe saldo registrado para '${item.productoNombre}' en el almacén.`,
        'STOCK_NOT_FOUND',
      );
    }

    const fisica = Number(saldo.cantidad_fisica);
    const reservada = Number(saldo.cantidad_reservada);
    const nuevaFisica = Number((fisica - cantidadBase).toFixed(3));
    const nuevaReservada = Number(Math.max(0, reservada - cantidadBase).toFixed(3));

    if (nuevaFisica < 0) {
      throw new AppError(
        400,
        `Stock físico insuficiente para despachar '${item.productoNombre}'.`,
        'NEGATIVE_STOCK_PREVENTED',
      );
    }

    await tx.execute(sql`
      UPDATE stock_saldo
      SET cantidad_fisica = ${nuevaFisica}::numeric,
          cantidad_reservada = ${nuevaReservada}::numeric,
          actualizado_en = NOW()
      WHERE producto_id = ${item.productoId}::uuid AND ubicacion_id = ${ubicacionId}::uuid
    `);

    const costoUnitario = await obtenerCostoPromedioVigente(tx, item.productoId, ubicacionId);

    await tx.insert(movimientoKardex).values({
      id: crypto.randomUUID(),
      productoId: item.productoId,
      ubicacionId,
      tipo: 'SALIDA',
      cantidadBase: (-cantidadBase).toFixed(3),
      costoUnitario: costoUnitario.toFixed(4),
      documentoTipo: 'ORDEN_DESPACHO',
      documentoId: proformaId,
      motivo: `Despacho de mercadería proforma ${numeroProforma}`,
      usuarioId,
      fechaOperacion: new Date(),
    });
  }

  await tx.update(proforma).set({ estado: 'DESPACHADO' }).where(eq(proforma.id, proformaId));
}

async function ejecutarLiberacionReserva(
  tx: DbTransaction,
  proformaId: string,
  ubicacionId: string,
  estadoPrevio: EstadoProforma,
  detalles: Array<{ productoId: string; cantidadTotalBase: string }>,
) {
  if (estadoPrevio === 'RESERVADO' || estadoPrevio === 'PREPARADO') {
    for (const item of ordenarDetallesParaBloqueo(detalles)) {
      const cantidadBase = Number(item.cantidadTotalBase);

      const saldoRes = await tx.execute<SaldoBloqueadoRow>(sql`
        SELECT producto_id, ubicacion_id, cantidad_fisica, cantidad_reservada
        FROM stock_saldo
        WHERE producto_id = ${item.productoId}::uuid AND ubicacion_id = ${ubicacionId}::uuid
        FOR UPDATE
      `);

      const saldo = saldoRes.rows[0];
      if (saldo) {
        const nuevaReservada = Number(
          Math.max(0, Number(saldo.cantidad_reservada) - cantidadBase).toFixed(3),
        );
        await tx.execute(sql`
          UPDATE stock_saldo
          SET cantidad_reservada = ${nuevaReservada}::numeric, actualizado_en = NOW()
          WHERE producto_id = ${item.productoId}::uuid AND ubicacion_id = ${ubicacionId}::uuid
        `);
      }
    }
  }

  await tx.update(proforma).set({ estado: 'ANULADO' }).where(eq(proforma.id, proformaId));
}

export const despachoRoutes = new Hono<AppContext>();

despachoRoutes.use('*', authMiddleware);

// POST /api/despacho/proformas
despachoRoutes.post('/', async (c) => {
  const dto = await parseJsonBody(c, crearProformaSchema);
  const user = c.get('user')!;
  const ipOrigen = c.get('clientIp');

  const created = await withDb(c.env, async (db) => {
    return db.transaction(async (tx) => {
      // 1. Validar cliente y lista de precios
      const [cliRow] = await tx
        .select({ cliente, listaPrecio })
        .from(cliente)
        .innerJoin(listaPrecio, eq(cliente.listaPrecioId, listaPrecio.id))
        .where(eq(cliente.id, dto.cliente_id))
        .limit(1);

      if (!cliRow) {
        throw new AppError(404, `El cliente con ID '${dto.cliente_id}' no existe.`, 'CLIENT_NOT_FOUND');
      }
      if (!cliRow.cliente.activo) {
        throw new AppError(400, `El cliente '${cliRow.cliente.razonSocial}' está inactivo.`, 'CLIENT_INACTIVE');
      }
      if (!cliRow.listaPrecio.activo) {
        throw new AppError(400, 'El cliente no tiene una lista de precios activa.', 'PRICE_LIST_INACTIVE');
      }

      // 2. Validar almacén origen
      const [almacen] = await tx
        .select()
        .from(ubicacion)
        .where(eq(ubicacion.id, dto.ubicacion_id))
        .limit(1);

      if (!almacen) {
        throw new AppError(404, `El almacén con ID '${dto.ubicacion_id}' no existe.`, 'WAREHOUSE_NOT_FOUND');
      }
      if (!almacen.activo) {
        throw new AppError(400, `El almacén '${almacen.nombre}' está inactivo.`, 'WAREHOUSE_INACTIVE');
      }
      if (almacen.tipo === 'BODEGA_MOVIL') {
        throw new AppError(
          400,
          'El despacho físico de oficina no puede originarse desde una BODEGA_MOVIL.',
          'INVALID_WAREHOUSE_TYPE',
        );
      }

      // 3. Calcular ítems y precios en servidor (sin confiar en precios de cliente)
      const itemsCalculados: Array<{
        productoId: string;
        presentacionId: string | null;
        cantidadPresentacion: string;
        cantidadUnidadesSueltas: string;
        cantidadTotalBase: string;
        precioUnitarioBase: string;
        subtotal: string;
        productoNombre: string;
      }> = [];

      let subtotalGeneral = 0;

      for (const item of dto.items) {
        const [prod] = await tx
          .select()
          .from(producto)
          .where(eq(producto.id, item.producto_id))
          .limit(1);

        if (!prod || !prod.activo) {
          throw new AppError(
            400,
            `El producto '${item.producto_id}' no existe o está inactivo.`,
            'PRODUCT_INVALID',
          );
        }

        let factor = 1;
        let presId: string | null = null;
        if (item.presentacion_id) {
          const [pres] = await tx
            .select()
            .from(presentacion)
            .where(eq(presentacion.id, item.presentacion_id))
            .limit(1);

          if (!pres || pres.productoId !== prod.id || !pres.activo) {
            throw new AppError(
              400,
              `Presentación comercial inválida para '${prod.nombre}'.`,
              'PRESENTATION_INVALID',
            );
          }
          factor = Number(pres.factor);
          presId = pres.id;
        }

        const cajas = item.cantidad_presentacion ?? 0;
        const sueltas = item.unidades_sueltas ?? 0;
        const totalBase =
          item.cantidad_total_base && item.cantidad_total_base > 0 && !presId
            ? Number(item.cantidad_total_base.toFixed(3))
            : Number((cajas * factor + sueltas).toFixed(3));

        if (totalBase <= 0) {
          throw new AppError(
            400,
            `La cantidad a despachar de '${prod.nombre}' debe ser mayor a cero.`,
            'INVALID_QUANTITY',
          );
        }

        const [precioRow] = await tx
          .select()
          .from(precioProducto)
          .where(
            and(
              eq(precioProducto.listaPrecioId, cliRow.cliente.listaPrecioId),
              eq(precioProducto.productoId, prod.id),
            ),
          )
          .limit(1);

        if (!precioRow) {
          throw new AppError(
            400,
            `El producto '${prod.nombre}' no tiene precio en la lista '${cliRow.listaPrecio.nombre}'.`,
            'PRICE_NOT_ASSIGNED',
          );
        }

        const precioUnit = Number(precioRow.precio);
        const subtotalItem = Number((totalBase * precioUnit).toFixed(4));
        subtotalGeneral += subtotalItem;

        itemsCalculados.push({
          productoId: prod.id,
          presentacionId: presId,
          cantidadPresentacion: cajas.toFixed(3),
          cantidadUnidadesSueltas: sueltas.toFixed(3),
          cantidadTotalBase: totalBase.toFixed(3),
          precioUnitarioBase: precioUnit.toFixed(4),
          subtotal: subtotalItem.toFixed(4),
          productoNombre: prod.nombre,
        });
      }

      const subtotalFinal = Number(subtotalGeneral.toFixed(4));
      const igvFinal = Number((subtotalFinal * 0.18).toFixed(4));
      const totalFinal = Number((subtotalFinal + igvFinal).toFixed(4));

      // 4. Correlativo atómico con secuencia PostgreSQL (migración 006)
      const seqRes = await tx.execute<{ val: string }>(
        sql`SELECT nextval('seq_proforma_correlativo')::text AS val`,
      );
      const fechaStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
      const numeroProforma = `PROF-${fechaStr.slice(2)}-${String(seqRes.rows[0].val).padStart(4, '0')}`;

      const [nuevaProforma] = await tx
        .insert(proforma)
        .values({
          numero: numeroProforma,
          clienteId: dto.cliente_id,
          listaPrecioId: cliRow.cliente.listaPrecioId,
          ubicacionId: dto.ubicacion_id,
          estado: 'BORRADOR',
          subtotal: subtotalFinal.toFixed(4),
          igv: igvFinal.toFixed(4),
          total: totalFinal.toFixed(4),
          observaciones: dto.observaciones || null,
          creadoPor: user.id,
        })
        .returning();

      await tx.insert(proformaDetalle).values(
        itemsCalculados.map((it) => ({
          proformaId: nuevaProforma.id,
          productoId: it.productoId,
          presentacionId: it.presentacionId,
          cantidadPresentacion: it.cantidadPresentacion,
          cantidadUnidadesSueltas: it.cantidadUnidadesSueltas,
          cantidadTotalBase: it.cantidadTotalBase,
          precioUnitarioBase: it.precioUnitarioBase,
          subtotal: it.subtotal,
        })),
      );

      if (dto.estado_inicial === 'RESERVADO') {
        await ejecutarReservaStock(tx, nuevaProforma.id, dto.ubicacion_id, itemsCalculados);
      }

      await registrarAuditoria(tx, {
        entidad: 'proforma',
        registroId: nuevaProforma.id,
        accion: 'INSERT',
        usuarioId: user.id,
        ipOrigen,
        valorNuevo: {
          numero: nuevaProforma.numero,
          cliente_id: nuevaProforma.clienteId,
          total: totalFinal,
          estado: dto.estado_inicial,
        },
      });

      return obtenerProformaDetallada(tx, nuevaProforma.id);
    });
  });

  return c.json(created, 201);
});

// PATCH /api/despacho/proformas/:id/estado
despachoRoutes.patch('/:id/estado', async (c) => {
  const id = parseUuidParam(c.req.param('id'));
  const dto = await parseJsonBody(c, cambiarEstadoProformaSchema);
  const user = c.get('user')!;
  const ipOrigen = c.get('clientIp');

  const updated = await withDb(c.env, async (db) => {
    return db.transaction(async (tx) => {
      // Bloqueo pesimista sobre la proforma dentro de la transacción (evita TOCTOU / doble despacho)
      const lockRes = await tx.execute<{
        id: string;
        numero: string;
        ubicacion_id: string;
        estado: EstadoProforma;
        creado_por: string;
      }>(sql`
        SELECT id, numero, ubicacion_id, estado, creado_por
        FROM proforma
        WHERE id = ${id}::uuid
        FOR UPDATE
      `);

      const row = lockRes.rows[0];
      if (!row) {
        throw new AppError(404, `La proforma con ID '${id}' no existe.`, 'PROFORMA_NOT_FOUND');
      }

      // Cierre de IDOR (RNF-009)
      validarPropiedadProforma(row.creado_por, user);

      const estadoActual = row.estado;
      const nuevoEstado = dto.nuevo_estado;

      if (estadoActual === nuevoEstado) {
        return obtenerProformaDetallada(tx, id);
      }

      if (estadoActual === 'DESPACHADO') {
        throw new AppError(
          400,
          'Una proforma DESPACHADA no puede modificarse aquí. Use POST /api/despacho/proformas/:id/anular-despachada.',
          'REQUIRES_FORMAL_ANNULMENT',
        );
      }

      if (estadoActual === 'ANULADO') {
        throw new AppError(400, 'Una proforma ANULADA no puede cambiar de estado.', 'ALREADY_ANNULLED');
      }

      validarTransicionEstado(estadoActual, nuevoEstado);
      validarPermisoRolDespacho(nuevoEstado, user.rol);

      const detalles = await tx
        .select({
          productoId: proformaDetalle.productoId,
          cantidadTotalBase: proformaDetalle.cantidadTotalBase,
          productoNombre: producto.nombre,
        })
        .from(proformaDetalle)
        .innerJoin(producto, eq(proformaDetalle.productoId, producto.id))
        .where(eq(proformaDetalle.proformaId, id));

      if (nuevoEstado === 'RESERVADO') {
        await ejecutarReservaStock(tx, id, row.ubicacion_id, detalles);
      } else if (nuevoEstado === 'PREPARADO') {
        await tx.update(proforma).set({ estado: 'PREPARADO' }).where(eq(proforma.id, id));
      } else if (nuevoEstado === 'DESPACHADO') {
        await ejecutarDespachoStock(tx, id, row.numero, row.ubicacion_id, detalles, user.id);
      } else if (nuevoEstado === 'ANULADO') {
        await ejecutarLiberacionReserva(tx, id, row.ubicacion_id, estadoActual, detalles);
      }

      await registrarAuditoria(tx, {
        entidad: 'proforma',
        registroId: id,
        accion: nuevoEstado === 'ANULADO' ? 'ANULACION' : 'UPDATE',
        usuarioId: user.id,
        ipOrigen,
        valorAnterior: { estado: estadoActual },
        valorNuevo: { estado: nuevoEstado, motivo: dto.motivo || null },
      });

      return obtenerProformaDetallada(tx, id);
    });
  });

  return c.json(updated);
});

// POST /api/despacho/proformas/:id/anular-despachada (RF-068 — Anulación formal con contra-asiento Kárdex)
despachoRoutes.post(
  '/:id/anular-despachada',
  requireRoles(ROLES.ADMINISTRADOR_PROPIETARIO, ROLES.ADMINISTRADOR_SECUNDARIO),
  async (c) => {
    const id = parseUuidParam(c.req.param('id'));
    const dto = await parseJsonBody(c, anularDespachadaSchema);
    const user = c.get('user')!;
    const ipOrigen = c.get('clientIp');

    const result = await withDb(c.env, async (db) => {
      return db.transaction(async (tx) => {
        const lockRes = await tx.execute<{
          id: string;
          numero: string;
          ubicacion_id: string;
          estado: EstadoProforma;
        }>(sql`
          SELECT id, numero, ubicacion_id, estado
          FROM proforma
          WHERE id = ${id}::uuid
          FOR UPDATE
        `);

        const row = lockRes.rows[0];
        if (!row) {
          throw new AppError(404, `La proforma con ID '${id}' no existe.`, 'PROFORMA_NOT_FOUND');
        }
        if (row.estado !== 'DESPACHADO') {
          throw new AppError(
            400,
            `Solo se puede usar anulación formal sobre proformas DESPACHADAS (estado actual: '${row.estado}').`,
            'INVALID_STATE_FOR_FORMAL_ANNULMENT',
          );
        }

        const detalles = await tx
          .select({
            productoId: proformaDetalle.productoId,
            cantidadTotalBase: proformaDetalle.cantidadTotalBase,
          })
          .from(proformaDetalle)
          .where(eq(proformaDetalle.proformaId, id));

        for (const item of ordenarDetallesParaBloqueo(detalles)) {
          const cantidadBase = Number(item.cantidadTotalBase);

          await tx.execute(sql`
            INSERT INTO stock_saldo (producto_id, ubicacion_id, cantidad_fisica, cantidad_reservada, actualizado_en)
            VALUES (${item.productoId}::uuid, ${row.ubicacion_id}::uuid, 0, 0, NOW())
            ON CONFLICT (producto_id, ubicacion_id) DO NOTHING
          `);

          const saldoRes = await tx.execute<SaldoBloqueadoRow>(sql`
            SELECT producto_id, ubicacion_id, cantidad_fisica, cantidad_reservada
            FROM stock_saldo
            WHERE producto_id = ${item.productoId}::uuid AND ubicacion_id = ${row.ubicacion_id}::uuid
            FOR UPDATE
          `);

          const nuevaFisica = Number(
            (Number(saldoRes.rows[0].cantidad_fisica) + cantidadBase).toFixed(3),
          );

          await tx.execute(sql`
            UPDATE stock_saldo
            SET cantidad_fisica = ${nuevaFisica}::numeric, actualizado_en = NOW()
            WHERE producto_id = ${item.productoId}::uuid AND ubicacion_id = ${row.ubicacion_id}::uuid
          `);

          const costoUnitario = await obtenerCostoPromedioVigente(tx, item.productoId, row.ubicacion_id);

          await tx.insert(movimientoKardex).values({
            id: crypto.randomUUID(),
            productoId: item.productoId,
            ubicacionId: row.ubicacion_id,
            tipo: 'ANULACION_DESPACHO',
            cantidadBase: cantidadBase.toFixed(3),
            costoUnitario: costoUnitario.toFixed(4),
            documentoTipo: 'ANULACION_DESPACHO',
            documentoId: id,
            motivo: `Anulación formal proforma ${row.numero}: ${dto.motivo}`,
            usuarioId: user.id,
            fechaOperacion: new Date(),
          });
        }

        await tx
          .update(proforma)
          .set({ estado: 'ANULADO', observaciones: `[ANULADA] ${dto.motivo}` })
          .where(eq(proforma.id, id));

        await registrarAuditoria(tx, {
          entidad: 'proforma',
          registroId: id,
          accion: 'ANULACION',
          usuarioId: user.id,
          ipOrigen,
          valorAnterior: { estado: 'DESPACHADO' },
          valorNuevo: { estado: 'ANULADO', motivo: dto.motivo, tipo: 'ANULACION_FORMAL_DESPACHO' },
        });

        return obtenerProformaDetallada(tx, id);
      });
    });

    return c.json(result);
  },
);

// GET /api/despacho/proformas
despachoRoutes.get('/', async (c) => {
  const query = parseQueryParams(c, consultarProformasQuerySchema);
  const user = c.get('user')!;

  const result = await withDb(c.env, async (db) => {
    const conditions = [];

    if (query.cliente_id) conditions.push(eq(proforma.clienteId, query.cliente_id));
    if (query.ubicacion_id) conditions.push(eq(proforma.ubicacionId, query.ubicacion_id));
    if (query.estado) conditions.push(eq(proforma.estado, query.estado));
    if (query.fecha_desde) conditions.push(gte(proforma.creadoEn, new Date(query.fecha_desde)));
    if (query.fecha_hasta) conditions.push(lte(proforma.creadoEn, new Date(query.fecha_hasta)));
    if (user.rol === ROLES.VENDEDOR) {
      conditions.push(eq(proforma.creadoPor, user.id));
    }
    if (query.busqueda) {
      const pattern = `%${query.busqueda}%`;
      conditions.push(
        or(
          ilike(proforma.numero, pattern),
          ilike(cliente.razonSocial, pattern),
          ilike(cliente.numeroDocumento, pattern),
        ),
      );
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [{ total }] = await db
      .select({ total: sql<number>`count(*)::int` })
      .from(proforma)
      .innerJoin(cliente, eq(proforma.clienteId, cliente.id))
      .where(whereClause);

    const rows = await db
      .select({
        proforma,
        cliente: {
          id: cliente.id,
          razon_social: cliente.razonSocial,
          numero_documento: cliente.numeroDocumento,
          tipo_documento: cliente.tipoDocumento,
        },
        ubicacion: {
          id: ubicacion.id,
          codigo: ubicacion.codigo,
          nombre: ubicacion.nombre,
        },
        usuario: {
          id: usuario.id,
          username: usuario.username,
          nombre_completo: usuario.nombreCompleto,
        },
        total_items: sql<number>`(SELECT count(*)::int FROM proforma_detalle pd WHERE pd.proforma_id = ${proforma.id})`,
      })
      .from(proforma)
      .innerJoin(cliente, eq(proforma.clienteId, cliente.id))
      .innerJoin(ubicacion, eq(proforma.ubicacionId, ubicacion.id))
      .innerJoin(usuario, eq(proforma.creadoPor, usuario.id))
      .where(whereClause)
      .orderBy(desc(proforma.creadoEn))
      .limit(query.limit)
      .offset((query.page - 1) * query.limit);

    return {
      total,
      pagina: query.page,
      limite: query.limit,
      total_paginas: Math.ceil(total / query.limit),
      items: rows.map((r) => ({
        id: r.proforma.id,
        numero: r.proforma.numero,
        estado: r.proforma.estado,
        cliente: r.cliente,
        ubicacion: r.ubicacion,
        usuario: r.usuario,
        total_items: r.total_items,
        subtotal: Number(r.proforma.subtotal),
        igv: Number(r.proforma.igv),
        total: Number(r.proforma.total),
        creado_en: r.proforma.creadoEn,
      })),
    };
  });

  return c.json(result);
});

// GET /api/despacho/proformas/:id (con protección anti-IDOR)
despachoRoutes.get('/:id', async (c) => {
  const id = parseUuidParam(c.req.param('id'));
  const user = c.get('user')!;

  const found = await withDb(c.env, (db) => obtenerProformaDetallada(db, id));
  validarPropiedadProforma(found.creado_por, user);

  return c.json(found);
});

// GET /api/despacho/proformas/:id/orden-despacho (con protección anti-IDOR)
despachoRoutes.get('/:id/orden-despacho', async (c) => {
  const id = parseUuidParam(c.req.param('id'));
  const user = c.get('user')!;

  const p = await withDb(c.env, (db) => obtenerProformaDetallada(db, id));
  validarPropiedadProforma(p.creado_por, user);

  const itemsFormateados = p.proforma_detalle.map((det, index) => {
    const cajas = det.cantidad_presentacion;
    const sueltas = det.cantidad_unidades_sueltas;
    const unidadBase = det.producto.unidad_base;

    let descripcionEmpaque = `${det.cantidad_total_base} ${unidadBase}(s)`;
    if (det.presentacion) {
      const partes: string[] = [];
      if (cajas > 0) partes.push(`${cajas} ${det.presentacion.nombre}`);
      if (sueltas > 0) partes.push(`${sueltas} ${unidadBase}(s) suelta(s)`);
      descripcionEmpaque = partes.join(' + ');
    }

    return {
      linea: index + 1,
      producto: det.producto,
      presentacion: det.presentacion,
      descripcion_empaque: descripcionEmpaque,
      cantidad_total_base: det.cantidad_total_base,
      precio_unitario: det.precio_unitario_base,
      subtotal: det.subtotal,
    };
  });

  const totalUnidadesBase = itemsFormateados.reduce((acc, it) => acc + it.cantidad_total_base, 0);

  return c.json({
    orden_despacho_id: p.id,
    numero_documento: p.numero,
    fecha_emision: p.creado_en,
    estado: p.estado,
    almacen_origen: {
      id: p.ubicacion.id,
      codigo: p.ubicacion.codigo,
      nombre: p.ubicacion.nombre,
    },
    cliente: p.cliente,
    vendedor: p.usuario,
    observaciones: p.observaciones,
    items: itemsFormateados,
    resumen_carga: {
      total_items: itemsFormateados.length,
      total_unidades_base: Number(totalUnidadesBase.toFixed(3)),
      total_monetario: p.total,
    },
  });
});
