import { Hono } from 'hono';
import { z } from 'zod';
import { and, desc, eq, gte, inArray, lte, ne, sql } from 'drizzle-orm';
import { withDb, type DbClient, type DbTransaction } from '../db/client';
import {
  cargaDetalle,
  cargaDistribucion,
  movimientoKardex,
  presentacion,
  producto,
  stockSaldo,
  ubicacion,
  usuario,
  vehiculo,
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
import { ROLES, type AppContext, type AuthUser } from '../types/env';

export const ESTADOS_CARGA = ['PENDIENTE', 'EN_RUTA', 'FINALIZADA'] as const;

export const crearCargaDetalleSchema = z.object({
  producto_id: uuidCustomSchema,
  presentacion_id: uuidCustomSchema.optional().nullable(),
  cantidad_presentacion: z.coerce.number().min(0).optional().default(0),
  cantidad_unidades_sueltas: z.coerce.number().min(0).optional().default(0),
  cantidad_total_base: z.coerce.number().min(0).optional(),
  observaciones: z.string().trim().max(300).optional().nullable(),
});

export const crearCargaSchema = z.object({
  almacen_origen_id: uuidCustomSchema,
  vehiculo_id: uuidCustomSchema,
  trabajador_id: uuidCustomSchema,
  fecha_salida: z.string().trim().optional(),
  observaciones: z.string().trim().max(500).optional().nullable(),
  detalles: z.array(crearCargaDetalleSchema).min(1, 'Debe incluir al menos un producto en la carga.'),
});

const consultarCargasQuerySchema = z.object({
  estado: z.enum(ESTADOS_CARGA).optional(),
  vehiculo_id: uuidCustomSchema.optional(),
  trabajador_id: uuidCustomSchema.optional(),
  fecha_desde: z.string().trim().optional(),
  fecha_hasta: z.string().trim().optional(),
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(100).optional().default(50),
});

/**
 * Protección anti-IDOR en cargas: un VENDEDOR solo consulta sus propias cargas asignadas.
 */
export function validarPropiedadCarga(trabajadorId: string, user: AuthUser): void {
  if (user.rol === ROLES.VENDEDOR && trabajadorId !== user.id) {
    throw new AppError(
      403,
      'No tiene permisos para consultar una carga asignada a otro vendedor.',
      'IDOR_FORBIDDEN',
    );
  }
}

type SaldoUbicacionRow = {
  ubicacion_id: string;
  cantidad_fisica: string | number;
  cantidad_reservada: string | number;
};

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

  const parsed = res.rows[0]?.costo_promedio ? Number(res.rows[0].costo_promedio) : 0;
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

async function obtenerCargaDetallada(executor: DbClient | DbTransaction, id: string) {
  const [cRow] = await executor
    .select()
    .from(cargaDistribucion)
    .where(eq(cargaDistribucion.id, id))
    .limit(1);

  if (!cRow) {
    throw new AppError(404, `La carga de distribución con ID '${id}' no existe.`, 'CARGA_NOT_FOUND');
  }

  const [[almacen], [bodega], [veh], [trab], detalles] = await Promise.all([
    executor
      .select({ id: ubicacion.id, codigo: ubicacion.codigo, nombre: ubicacion.nombre })
      .from(ubicacion)
      .where(eq(ubicacion.id, cRow.almacenOrigenId))
      .limit(1),
    executor
      .select({ id: ubicacion.id, codigo: ubicacion.codigo, nombre: ubicacion.nombre })
      .from(ubicacion)
      .where(eq(ubicacion.id, cRow.bodegaMovilId))
      .limit(1),
    executor
      .select({
        id: vehiculo.id,
        placa: vehiculo.placa,
        marca: vehiculo.marca,
        modelo: vehiculo.modelo,
      })
      .from(vehiculo)
      .where(eq(vehiculo.id, cRow.vehiculoId))
      .limit(1),
    executor
      .select({
        id: usuario.id,
        nombre_completo: usuario.nombreCompleto,
        username: usuario.username,
        email: usuario.email,
      })
      .from(usuario)
      .where(eq(usuario.id, cRow.trabajadorId))
      .limit(1),
    executor
      .select({
        detalle: cargaDetalle,
        producto: {
          id: producto.id,
          codigo_interno: producto.codigoInterno,
          nombre: producto.nombre,
          unidad_base: producto.unidadBase,
        },
        presentacion: {
          id: presentacion.id,
          nombre: presentacion.nombre,
          factor: presentacion.factor,
        },
      })
      .from(cargaDetalle)
      .innerJoin(producto, eq(cargaDetalle.productoId, producto.id))
      .leftJoin(presentacion, eq(cargaDetalle.presentacionId, presentacion.id))
      .where(eq(cargaDetalle.cargaDistribucionId, id)),
  ]);

  return {
    id: cRow.id,
    codigo: cRow.codigo,
    almacen_origen_id: cRow.almacenOrigenId,
    vehiculo_id: cRow.vehiculoId,
    trabajador_id: cRow.trabajadorId,
    bodega_movil_id: cRow.bodegaMovilId,
    estado: cRow.estado,
    fecha_salida: cRow.fechaSalida,
    fecha_cierre: cRow.fechaCierre,
    observaciones: cRow.observaciones,
    creado_por: cRow.creadoPor,
    despachado_por: cRow.despachadoPor,
    creado_en: cRow.creadoEn,
    actualizado_en: cRow.actualizadoEn,
    almacen_origen: almacen ?? null,
    bodega_movil: bodega ?? null,
    vehiculo: veh ?? null,
    trabajador: trab ?? null,
    carga_detalle: detalles.map((d) => ({
      id: d.detalle.id,
      carga_distribucion_id: d.detalle.cargaDistribucionId,
      producto_id: d.detalle.productoId,
      presentacion_id: d.detalle.presentacionId,
      cantidad_presentacion: Number(d.detalle.cantidadPresentacion),
      cantidad_unidades_sueltas: Number(d.detalle.cantidadUnidadesSueltas),
      cantidad_total_base: Number(d.detalle.cantidadTotalBase),
      observaciones: d.detalle.observaciones,
      producto: d.producto,
      presentacion: d.presentacion?.id
        ? {
            id: d.presentacion.id,
            nombre: d.presentacion.nombre,
            factor: Number(d.presentacion.factor),
          }
        : null,
    })),
  };
}

export const cargasRoutes = new Hono<AppContext>();

cargasRoutes.use('*', authMiddleware);

// POST /api/distribucion/cargas
cargasRoutes.post(
  '/cargas',
  requireRoles(
    ROLES.ADMINISTRADOR_PROPIETARIO,
    ROLES.ADMINISTRADOR_SECUNDARIO,
    ROLES.OPERADOR_ALMACEN,
  ),
  async (c) => {
    const dto = await parseJsonBody(c, crearCargaSchema);
    const user = c.get('user')!;
    const ipOrigen = c.get('clientIp');

    const created = await withDb(c.env, async (db) => {
      return db.transaction(async (tx) => {
        const [almacen] = await tx
          .select()
          .from(ubicacion)
          .where(eq(ubicacion.id, dto.almacen_origen_id))
          .limit(1);

        if (!almacen || (almacen.tipo !== 'ALMACEN' && almacen.tipo !== 'ZONA')) {
          throw new AppError(
            400,
            'El almacén físico de origen seleccionado no es válido.',
            'INVALID_ORIGIN_WAREHOUSE',
          );
        }

        const [veh] = await tx
          .select()
          .from(vehiculo)
          .where(eq(vehiculo.id, dto.vehiculo_id))
          .limit(1);

        if (!veh) {
          throw new AppError(404, `El vehículo con ID '${dto.vehiculo_id}' no existe.`, 'VEHICLE_NOT_FOUND');
        }
        if (!veh.activo) {
          throw new AppError(400, `El vehículo '${veh.placa}' se encuentra inactivo.`, 'VEHICLE_INACTIVE');
        }

        const [trab] = await tx
          .select({ id: usuario.id, activo: usuario.activo })
          .from(usuario)
          .where(eq(usuario.id, dto.trabajador_id))
          .limit(1);

        if (!trab || !trab.activo) {
          throw new AppError(
            400,
            'El trabajador responsable no existe o no está activo.',
            'DRIVER_INACTIVE',
          );
        }

        const [cargaActiva] = await tx
          .select({ codigo: cargaDistribucion.codigo })
          .from(cargaDistribucion)
          .where(and(eq(cargaDistribucion.vehiculoId, veh.id), eq(cargaDistribucion.estado, 'EN_RUTA')))
          .limit(1);

        if (cargaActiva) {
          throw new AppError(
            400,
            `El vehículo '${veh.placa}' ya se encuentra en ruta con la carga '${cargaActiva.codigo}'.`,
            'VEHICLE_ALREADY_IN_ROUTE',
          );
        }

        // Asegurar BODEGA_MOVIL del vehículo
        let [bodegaMovil] = await tx
          .select({ id: ubicacion.id })
          .from(ubicacion)
          .where(and(eq(ubicacion.vehiculoId, veh.id), eq(ubicacion.tipo, 'BODEGA_MOVIL')))
          .limit(1);

        if (!bodegaMovil) {
          const [nuevaBm] = await tx
            .insert(ubicacion)
            .values({
              tipo: 'BODEGA_MOVIL',
              codigo: `BM-${veh.placa}`,
              nombre: `Bodega Móvil - ${veh.placa}`,
              vehiculoId: veh.id,
              trabajadorId: dto.trabajador_id,
              activo: true,
            })
            .returning({ id: ubicacion.id });
          bodegaMovil = nuevaBm;
        }

        // Procesar detalles
        const itemsProcesados: Array<{
          productoId: string;
          presentacionId: string | null;
          cantidadPresentacion: string;
          cantidadUnidadesSueltas: string;
          cantidadTotalBase: string;
          observaciones: string | null;
        }> = [];

        for (const d of dto.detalles) {
          const [prod] = await tx
            .select({ id: producto.id, nombre: producto.nombre, activo: producto.activo })
            .from(producto)
            .where(eq(producto.id, d.producto_id))
            .limit(1);

          if (!prod || !prod.activo) {
            throw new AppError(
              400,
              `El producto '${d.producto_id}' no existe o está inactivo.`,
              'PRODUCT_INVALID',
            );
          }

          let factor = 1;
          if (d.presentacion_id) {
            const [pres] = await tx
              .select()
              .from(presentacion)
              .where(eq(presentacion.id, d.presentacion_id))
              .limit(1);
            if (!pres || pres.productoId !== prod.id || !pres.activo) {
              throw new AppError(
                400,
                `Presentación inválida para '${prod.nombre}'.`,
                'PRESENTATION_INVALID',
              );
            }
            factor = Number(pres.factor);
          }

          const cantPres = d.cantidad_presentacion ?? 0;
          const cantSueltas = d.cantidad_unidades_sueltas ?? 0;
          const totalBase =
            d.cantidad_total_base && d.cantidad_total_base > 0
              ? Number(d.cantidad_total_base.toFixed(3))
              : Number((cantPres * factor + cantSueltas).toFixed(3));

          if (totalBase <= 0) {
            throw new AppError(
              400,
              `La cantidad total base para '${prod.nombre}' debe ser mayor a 0.`,
              'INVALID_QUANTITY',
            );
          }

          itemsProcesados.push({
            productoId: prod.id,
            presentacionId: d.presentacion_id || null,
            cantidadPresentacion: cantPres.toFixed(3),
            cantidadUnidadesSueltas: cantSueltas.toFixed(3),
            cantidadTotalBase: totalBase.toFixed(3),
            observaciones: d.observaciones || null,
          });
        }

        // Correlativo atómico con secuencia PostgreSQL (migración 006)
        const fechaSalida = dto.fecha_salida ? new Date(dto.fecha_salida) : new Date();
        const prefixFecha = fechaSalida.toISOString().slice(0, 10).replace(/-/g, '');
        const seqRes = await tx.execute<{ val: string }>(
          sql`SELECT nextval('seq_carga_correlativo')::text AS val`,
        );
        const codigoCarga = `CARGA-${prefixFecha}-${String(seqRes.rows[0].val).padStart(4, '0')}`;

        const [nuevaCarga] = await tx
          .insert(cargaDistribucion)
          .values({
            codigo: codigoCarga,
            almacenOrigenId: dto.almacen_origen_id,
            vehiculoId: veh.id,
            trabajadorId: dto.trabajador_id,
            bodegaMovilId: bodegaMovil.id,
            estado: 'PENDIENTE',
            fechaSalida,
            observaciones: dto.observaciones || null,
            creadoPor: user.id,
          })
          .returning();

        await tx.insert(cargaDetalle).values(
          itemsProcesados.map((it) => ({
            cargaDistribucionId: nuevaCarga.id,
            ...it,
          })),
        );

        await registrarAuditoria(tx, {
          entidad: 'carga_distribucion',
          registroId: nuevaCarga.id,
          accion: 'INSERT',
          usuarioId: user.id,
          ipOrigen,
          valorNuevo: {
            codigo: nuevaCarga.codigo,
            vehiculo: veh.placa,
            items: itemsProcesados.length,
          },
        });

        return obtenerCargaDetallada(tx, nuevaCarga.id);
      });
    });

    return c.json(created, 201);
  },
);

// PATCH /api/distribucion/cargas/:id/despachar (FOR UPDATE + transferencia de costo_unitario real)
cargasRoutes.patch(
  '/cargas/:id/despachar',
  requireRoles(
    ROLES.ADMINISTRADOR_PROPIETARIO,
    ROLES.ADMINISTRADOR_SECUNDARIO,
    ROLES.OPERADOR_ALMACEN,
  ),
  async (c) => {
    const id = parseUuidParam(c.req.param('id'));
    const user = c.get('user')!;
    const ipOrigen = c.get('clientIp');

    const dispatched = await withDb(c.env, async (db) => {
      return db.transaction(async (tx) => {
        // 1. Bloqueo pesimista sobre la carga (impide doble despacho concurrente)
        const lockRes = await tx.execute<{
          id: string;
          codigo: string;
          estado: string;
          almacen_origen_id: string;
          bodega_movil_id: string;
          vehiculo_id: string;
        }>(sql`
          SELECT id, codigo, estado, almacen_origen_id, bodega_movil_id, vehiculo_id
          FROM carga_distribucion
          WHERE id = ${id}::uuid
          FOR UPDATE
        `);

        const row = lockRes.rows[0];
        if (!row) {
          throw new AppError(404, `La carga de distribución con ID '${id}' no existe.`, 'CARGA_NOT_FOUND');
        }
        if (row.estado !== 'PENDIENTE') {
          throw new AppError(
            400,
            `Solo es posible despachar cargas en estado PENDIENTE (estado actual: '${row.estado}').`,
            'INVALID_CARGA_STATE',
          );
        }

        const [otraEnRuta] = await tx
          .select({ codigo: cargaDistribucion.codigo })
          .from(cargaDistribucion)
          .where(
            and(
              eq(cargaDistribucion.vehiculoId, row.vehiculo_id),
              eq(cargaDistribucion.estado, 'EN_RUTA'),
              ne(cargaDistribucion.id, id),
            ),
          )
          .limit(1);

        if (otraEnRuta) {
          throw new AppError(
            400,
            `El vehículo ya tiene otra carga activa EN_RUTA (${otraEnRuta.codigo}).`,
            'VEHICLE_ALREADY_IN_ROUTE',
          );
        }

        const [[veh], detalles] = await Promise.all([
          tx.select({ placa: vehiculo.placa }).from(vehiculo).where(eq(vehiculo.id, row.vehiculo_id)).limit(1),
          tx
            .select({
              productoId: cargaDetalle.productoId,
              cantidadTotalBase: cargaDetalle.cantidadTotalBase,
              productoNombre: producto.nombre,
            })
            .from(cargaDetalle)
            .innerJoin(producto, eq(cargaDetalle.productoId, producto.id))
            .where(eq(cargaDetalle.cargaDistribucionId, id)),
        ]);

        const fechaOperacion = new Date();
        const detallesOrdenados = [...detalles].sort((a, b) =>
          a.productoId.localeCompare(b.productoId),
        );

        for (const item of detallesOrdenados) {
          const cantRequerida = Number(item.cantidadTotalBase);

          await tx.execute(sql`
            INSERT INTO stock_saldo (producto_id, ubicacion_id, cantidad_fisica, cantidad_reservada, actualizado_en)
            VALUES (${item.productoId}::uuid, ${row.almacen_origen_id}::uuid, 0, 0, NOW())
            ON CONFLICT (producto_id, ubicacion_id) DO NOTHING
          `);
          await tx.execute(sql`
            INSERT INTO stock_saldo (producto_id, ubicacion_id, cantidad_fisica, cantidad_reservada, actualizado_en)
            VALUES (${item.productoId}::uuid, ${row.bodega_movil_id}::uuid, 0, 0, NOW())
            ON CONFLICT (producto_id, ubicacion_id) DO NOTHING
          `);

          const [primeraUbic, segundaUbic] = [row.almacen_origen_id, row.bodega_movil_id].sort();
          const saldoRes = await tx.execute<SaldoUbicacionRow>(sql`
            SELECT ubicacion_id, cantidad_fisica, cantidad_reservada
            FROM stock_saldo
            WHERE producto_id = ${item.productoId}::uuid
              AND ubicacion_id IN (${primeraUbic}::uuid, ${segundaUbic}::uuid)
            ORDER BY ubicacion_id ASC
            FOR UPDATE
          `);

          const saldoOrigen = saldoRes.rows.find((s) => s.ubicacion_id === row.almacen_origen_id);
          const saldoBodega = saldoRes.rows.find((s) => s.ubicacion_id === row.bodega_movil_id);

          if (!saldoOrigen || !saldoBodega) {
            throw new AppError(400, `Error al bloquear saldos para '${item.productoNombre}'.`, 'LOCK_ERROR');
          }

          const fisicaOrigen = Number(saldoOrigen.cantidad_fisica);
          const disponibleOrigen = Number(
            (fisicaOrigen - Number(saldoOrigen.cantidad_reservada)).toFixed(3),
          );

          if (cantRequerida > disponibleOrigen) {
            throw new AppError(
              400,
              `Stock disponible insuficiente para '${item.productoNombre}'. Disponible: ${disponibleOrigen}, Solicitado: ${cantRequerida}.`,
              'INSUFFICIENT_STOCK',
            );
          }

          const nuevaFisicaOrigen = Number((fisicaOrigen - cantRequerida).toFixed(3));
          const nuevaFisicaBodega = Number((Number(saldoBodega.cantidad_fisica) + cantRequerida).toFixed(3));

          await tx.execute(sql`
            UPDATE stock_saldo
            SET cantidad_fisica = ${nuevaFisicaOrigen}::numeric, actualizado_en = NOW()
            WHERE producto_id = ${item.productoId}::uuid AND ubicacion_id = ${row.almacen_origen_id}::uuid
          `);
          await tx.execute(sql`
            UPDATE stock_saldo
            SET cantidad_fisica = ${nuevaFisicaBodega}::numeric, actualizado_en = NOW()
            WHERE producto_id = ${item.productoId}::uuid AND ubicacion_id = ${row.bodega_movil_id}::uuid
          `);

          // Transferir costo promedio ponderado REAL del almacén origen a la bodega móvil
          const costoReal = await obtenerCostoPromedioVigente(tx, item.productoId, row.almacen_origen_id);
          const salidaId = crypto.randomUUID();
          const entradaId = crypto.randomUUID();
          const placa = veh?.placa ?? 'S/P';

          await tx.insert(movimientoKardex).values([
            {
              id: salidaId,
              productoId: item.productoId,
              ubicacionId: row.almacen_origen_id,
              tipo: 'ASIGNACION_DISTRIBUCION',
              cantidadBase: (-cantRequerida).toFixed(3),
              costoUnitario: costoReal.toFixed(4),
              documentoTipo: 'CARGA_DISTRIBUCION',
              documentoId: id,
              motivo: `Carga a ruta - Vehículo ${placa} (${row.codigo})`,
              usuarioId: user.id,
              fechaOperacion,
            },
            {
              id: entradaId,
              productoId: item.productoId,
              ubicacionId: row.bodega_movil_id,
              tipo: 'ASIGNACION_DISTRIBUCION',
              cantidadBase: cantRequerida.toFixed(3),
              costoUnitario: costoReal.toFixed(4),
              documentoTipo: 'CARGA_DISTRIBUCION',
              documentoId: id,
              movimientoRefId: salidaId,
              motivo: `Recepción en bodega móvil - Vehículo ${placa} (${row.codigo})`,
              usuarioId: user.id,
              fechaOperacion,
            },
          ]);
        }

        await tx
          .update(cargaDistribucion)
          .set({ estado: 'EN_RUTA', despachadoPor: user.id })
          .where(eq(cargaDistribucion.id, id));

        await registrarAuditoria(tx, {
          entidad: 'carga_distribucion',
          registroId: id,
          accion: 'UPDATE',
          usuarioId: user.id,
          ipOrigen,
          valorAnterior: { estado: 'PENDIENTE' },
          valorNuevo: { estado: 'EN_RUTA', despachado_por: user.id },
        });

        return obtenerCargaDetallada(tx, id);
      });
    });

    return c.json(dispatched);
  },
);

// GET /api/distribucion/cargas
cargasRoutes.get('/cargas', async (c) => {
  const query = parseQueryParams(c, consultarCargasQuerySchema);
  const user = c.get('user')!;

  const result = await withDb(c.env, async (db) => {
    const conditions = [];
    if (user.rol === ROLES.VENDEDOR) {
      conditions.push(eq(cargaDistribucion.trabajadorId, user.id));
    } else if (query.trabajador_id) {
      conditions.push(eq(cargaDistribucion.trabajadorId, query.trabajador_id));
    }
    if (query.estado) conditions.push(eq(cargaDistribucion.estado, query.estado));
    if (query.vehiculo_id) conditions.push(eq(cargaDistribucion.vehiculoId, query.vehiculo_id));
    if (query.fecha_desde) conditions.push(gte(cargaDistribucion.fechaSalida, new Date(query.fecha_desde)));
    if (query.fecha_hasta) {
      const hasta = new Date(query.fecha_hasta);
      hasta.setHours(23, 59, 59, 999);
      conditions.push(lte(cargaDistribucion.fechaSalida, hasta));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [{ total }] = await db
      .select({ total: sql<number>`count(*)::int` })
      .from(cargaDistribucion)
      .where(whereClause);

    const rows = await db
      .select({ id: cargaDistribucion.id })
      .from(cargaDistribucion)
      .where(whereClause)
      .orderBy(desc(cargaDistribucion.creadoEn))
      .limit(query.limit)
      .offset((query.page - 1) * query.limit);

    const items = await Promise.all(rows.map((r) => obtenerCargaDetallada(db, r.id)));

    return {
      total,
      pagina: query.page,
      limite: query.limit,
      total_paginas: Math.ceil(total / query.limit),
      items,
    };
  });

  return c.json(result);
});

// GET /api/distribucion/cargas/:id
cargasRoutes.get('/cargas/:id', async (c) => {
  const id = parseUuidParam(c.req.param('id'));
  const user = c.get('user')!;

  const carga = await withDb(c.env, (db) => obtenerCargaDetallada(db, id));
  validarPropiedadCarga(carga.trabajador_id, user);

  return c.json(carga);
});

// GET /api/distribucion/bodegas-moviles
cargasRoutes.get('/bodegas-moviles', async (c) => {
  const user = c.get('user')!;

  const bodegas = await withDb(c.env, async (db) => {
    const conditions = [eq(ubicacion.tipo, 'BODEGA_MOVIL'), eq(ubicacion.activo, true)];
    if (user.rol === ROLES.VENDEDOR) {
      conditions.push(eq(ubicacion.trabajadorId, user.id));
    }

    const rows = await db
      .select({
        ubicacion,
        vehiculo: {
          id: vehiculo.id,
          placa: vehiculo.placa,
          marca: vehiculo.marca,
          modelo: vehiculo.modelo,
        },
        trabajador: {
          id: usuario.id,
          nombre_completo: usuario.nombreCompleto,
          username: usuario.username,
        },
      })
      .from(ubicacion)
      .leftJoin(vehiculo, eq(ubicacion.vehiculoId, vehiculo.id))
      .leftJoin(usuario, eq(ubicacion.trabajadorId, usuario.id))
      .where(and(...conditions));

    const ids = rows.map((r) => r.ubicacion.id);
    const saldos =
      ids.length > 0
        ? await db
            .select({
              ubicacionId: stockSaldo.ubicacionId,
              productoId: stockSaldo.productoId,
              cantidadFisica: stockSaldo.cantidadFisica,
              cantidadReservada: stockSaldo.cantidadReservada,
              productoNombre: producto.nombre,
              codigoInterno: producto.codigoInterno,
              unidadBase: producto.unidadBase,
            })
            .from(stockSaldo)
            .innerJoin(producto, eq(stockSaldo.productoId, producto.id))
            .where(inArray(stockSaldo.ubicacionId, ids))
        : [];

    return rows.map((r) => ({
      id: r.ubicacion.id,
      codigo: r.ubicacion.codigo,
      nombre: r.ubicacion.nombre,
      vehiculo: r.vehiculo?.id ? r.vehiculo : null,
      trabajador: r.trabajador?.id ? r.trabajador : null,
      stock: saldos
        .filter((s) => s.ubicacionId === r.ubicacion.id && Number(s.cantidadFisica) > 0)
        .map((s) => ({
          producto_id: s.productoId,
          codigo_interno: s.codigoInterno,
          nombre: s.productoNombre,
          unidad_base: s.unidadBase,
          cantidad_fisica: Number(s.cantidadFisica),
          cantidad_reservada: Number(s.cantidadReservada),
          cantidad_disponible: Number(
            (Number(s.cantidadFisica) - Number(s.cantidadReservada)).toFixed(3),
          ),
        })),
    }));
  });

  return c.json(bodegas);
});
