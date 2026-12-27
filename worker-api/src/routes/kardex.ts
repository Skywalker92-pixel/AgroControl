import { Hono } from 'hono';
import { z } from 'zod';
import { and, desc, eq, gte, lt, lte, sql, type SQL } from 'drizzle-orm';
import { withDb } from '../db/client';
import { movimientoKardex, producto, stockSaldo, ubicacion, usuario } from '../db/schema';
import { TIPOS_MOVIMIENTO_KARDEX } from '../lib/kardex';
import { authMiddleware, requireRoles } from '../middleware/auth';
import { AppError } from '../middleware/error-handler';
import { parseQueryParams, uuidCustomSchema } from '../middleware/validate';
import { ROLES, type AppContext } from '../types/env';

const optionalDateStr = z
  .string()
  .trim()
  .refine((v) => !Number.isNaN(Date.parse(v)), {
    message: 'Formato de fecha inválido.',
  })
  .optional();

export const consultarKardexQuerySchema = z.object({
  producto_id: uuidCustomSchema.optional(),
  productoId: uuidCustomSchema.optional(),
  ubicacion_id: uuidCustomSchema.optional(),
  ubicacionId: uuidCustomSchema.optional(),
  usuario_id: uuidCustomSchema.optional(),
  usuarioId: uuidCustomSchema.optional(),
  tipo: z.enum(TIPOS_MOVIMIENTO_KARDEX, { error: 'Tipo de movimiento Kárdex inválido.' }).optional(),
  fecha_desde: optionalDateStr,
  fecha_hasta: optionalDateStr,
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export const conciliarKardexQuerySchema = z.object({
  producto_id: uuidCustomSchema.optional(),
  productoId: uuidCustomSchema.optional(),
  ubicacion_id: uuidCustomSchema.optional(),
  ubicacionId: uuidCustomSchema.optional(),
});

function parseEndOfDayIfDateOnly(raw: string): Date {
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    return new Date(`${raw}T23:59:59.999Z`);
  }
  return new Date(raw);
}

export const kardexRoutes = new Hono<AppContext>();

// RBAC estricto: bloquea VENDEDOR con 403 para no exponer costos de compra ni libro mayor
kardexRoutes.use(
  '*',
  authMiddleware,
  requireRoles(
    ROLES.ADMINISTRADOR_PROPIETARIO,
    ROLES.ADMINISTRADOR_SECUNDARIO,
    ROLES.OPERADOR_ALMACEN,
  ),
);

// GET /api/kardex
kardexRoutes.get('/', async (c) => {
  const query = parseQueryParams(c, consultarKardexQuerySchema);
  const productoId = query.producto_id ?? query.productoId;
  const ubicacionId = query.ubicacion_id ?? query.ubicacionId;
  const usuarioId = query.usuario_id ?? query.usuarioId;
  const fechaDesde = query.fecha_desde ? new Date(query.fecha_desde) : undefined;
  const fechaHasta = query.fecha_hasta ? parseEndOfDayIfDateOnly(query.fecha_hasta) : undefined;

  if (fechaDesde && fechaHasta && fechaDesde.getTime() > fechaHasta.getTime()) {
    throw new AppError(
      400,
      "El parámetro 'fecha_desde' no puede ser posterior a 'fecha_hasta'.",
      'INVALID_DATE_RANGE',
    );
  }

  const result = await withDb(c.env, async (db) => {
    const conditions: SQL[] = [];
    const baseScopeConditions: SQL[] = [];

    if (productoId) {
      conditions.push(eq(movimientoKardex.productoId, productoId));
      baseScopeConditions.push(eq(movimientoKardex.productoId, productoId));
    }
    if (ubicacionId) {
      conditions.push(eq(movimientoKardex.ubicacionId, ubicacionId));
      baseScopeConditions.push(eq(movimientoKardex.ubicacionId, ubicacionId));
    }
    if (usuarioId) {
      conditions.push(eq(movimientoKardex.usuarioId, usuarioId));
    }
    if (query.tipo) {
      conditions.push(eq(movimientoKardex.tipo, query.tipo));
    }
    if (usuarioId) {
      conditions.push(eq(movimientoKardex.usuarioId, usuarioId));
    }
    if (fechaDesde) {
      conditions.push(gte(movimientoKardex.fechaOperacion, fechaDesde));
    }
    if (fechaHasta) {
      conditions.push(lte(movimientoKardex.fechaOperacion, fechaHasta));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
    const offset = (query.page - 1) * query.limit;

    let saldoInicialPeriodo = 0;
    if (fechaDesde) {
      const prevConditions = [...baseScopeConditions, lt(movimientoKardex.fechaOperacion, fechaDesde)];
      const [prevAgg] = await db
        .select({
          suma: sql<string>`COALESCE(SUM(${movimientoKardex.cantidadBase}), 0)`,
        })
        .from(movimientoKardex)
        .where(and(...prevConditions));
      saldoInicialPeriodo = Number(Number(prevAgg?.suma ?? 0).toFixed(3));
    }

    const [[aggPeriodo], rows] = await Promise.all([
      db
        .select({
          total: sql<number>`count(*)::int`,
          variacion: sql<string>`COALESCE(SUM(${movimientoKardex.cantidadBase}), 0)`,
        })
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
          ubic: {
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
        .orderBy(desc(movimientoKardex.fechaOperacion), desc(movimientoKardex.fechaRegistro))
        .limit(query.limit)
        .offset(offset),
    ]);

    const total = Number(aggPeriodo?.total ?? 0);
    const variacionPeriodo = Number(Number(aggPeriodo?.variacion ?? 0).toFixed(3));
    const saldoFinalPeriodo = Number((saldoInicialPeriodo + variacionPeriodo).toFixed(3));

    // Cálculo exacto en SQL del saldo acumulado resultante después de cada movimiento (RF-054)
    const saldoPorMovimiento = new Map<string, number>();
    if (rows.length > 0) {
      const uniqueProdIds = Array.from(new Set(rows.map((r) => r.mov.productoId)));
      const uniqueUbicIds = Array.from(new Set(rows.map((r) => r.mov.ubicacionId)));
      const pageRowIds = rows.map((r) => r.mov.id);

      const runningRes = await db.execute<{ id: string; saldo_posterior: string }>(sql`
        WITH running AS (
          SELECT
            id,
            SUM(cantidad_base) OVER (
              PARTITION BY producto_id, ubicacion_id
              ORDER BY fecha_operacion ASC, fecha_registro ASC, id ASC
            ) AS saldo_posterior
          FROM movimiento_kardex
          WHERE producto_id IN (${sql.join(
            uniqueProdIds.map((id) => sql`${id}::uuid`),
            sql`, `,
          )})
            AND ubicacion_id IN (${sql.join(
              uniqueUbicIds.map((id) => sql`${id}::uuid`),
              sql`, `,
            )})
        )
        SELECT id, saldo_posterior
        FROM running
        WHERE id IN (${sql.join(
          pageRowIds.map((id) => sql`${id}::uuid`),
          sql`, `,
        )})
      `);

      for (const r of runningRes.rows) {
        saldoPorMovimiento.set(r.id, Number(Number(r.saldo_posterior).toFixed(3)));
      }
    }

    return {
      total,
      pagina: query.page,
      limite: query.limit,
      total_paginas: Math.max(1, Math.ceil(total / query.limit)),
      saldo_inicial_periodo: saldoInicialPeriodo,
      variacion_periodo: variacionPeriodo,
      saldo_final_periodo: saldoFinalPeriodo,
      items: rows.map(({ mov, prod, ubic, usr }) => {
        const cantidadNum = Number(mov.cantidadBase);
        const saldoPosterior = saldoPorMovimiento.get(mov.id);
        const saldoPrevio =
          saldoPosterior !== undefined
            ? Number((saldoPosterior - cantidadNum).toFixed(3))
            : undefined;
        return {
          id: mov.id,
          producto: prod,
          ubicacion: ubic,
          tipo: mov.tipo,
          cantidad_base: cantidadNum,
          saldo_previo: saldoPrevio,
          saldo_posterior: saldoPosterior,
          costo_unitario: mov.costoUnitario !== null ? Number(mov.costoUnitario) : null,
          documento_tipo: mov.documentoTipo,
          documento_id: mov.documentoId,
          movimiento_ref_id: mov.movimientoRefId,
          motivo: mov.motivo,
          usuario: usr,
          fecha_operacion: mov.fechaOperacion,
          fecha_registro: mov.fechaRegistro,
        };
      }),
    };
  });

  c.header('X-Total-Count', String(result.total));
  c.header('X-Page', String(result.pagina));
  c.header('X-Limit', String(result.limite));

  return c.json(result);
});

// GET /api/kardex/conciliacion
kardexRoutes.get('/conciliacion', async (c) => {
  const query = parseQueryParams(c, conciliarKardexQuerySchema);
  const productoId = query.producto_id ?? query.productoId;
  const ubicacionId = query.ubicacion_id ?? query.ubicacionId;

  if (!productoId || !ubicacionId) {
    throw new AppError(
      400,
      "Los parámetros 'producto_id' y 'ubicacion_id' son obligatorios para conciliar.",
      'VALIDATION_ERROR',
    );
  }

  const result = await withDb(c.env, async (db) => {
    const [[kardexAgg], [saldoRow]] = await Promise.all([
      db
        .select({
          suma: sql<string>`COALESCE(SUM(${movimientoKardex.cantidadBase}), 0)`,
        })
        .from(movimientoKardex)
        .where(
          and(
            eq(movimientoKardex.productoId, productoId),
            eq(movimientoKardex.ubicacionId, ubicacionId),
          ),
        ),
      db
        .select()
        .from(stockSaldo)
        .where(
          and(
            eq(stockSaldo.productoId, productoId),
            eq(stockSaldo.ubicacionId, ubicacionId),
          ),
        )
        .limit(1),
    ]);

    const totalKardex = Number(Number(kardexAgg?.suma ?? 0).toFixed(3));
    const saldoFisico = Number(Number(saldoRow?.cantidadFisica ?? 0).toFixed(3));
    const saldoReservado = Number(Number(saldoRow?.cantidadReservada ?? 0).toFixed(3));
    const discrepancia = Number((saldoFisico - totalKardex).toFixed(3));

    return {
      producto_id: productoId,
      ubicacion_id: ubicacionId,
      total_kardex: totalKardex,
      saldo_fisico: saldoFisico,
      saldo_reservado: saldoReservado,
      discrepancia,
      conciliado: discrepancia === 0,
      estado: discrepancia === 0 ? 'CONCILIADO_OK' : 'DISCREPANCIA_DETECTADA',
    };
  });

  return c.json(result);
});
