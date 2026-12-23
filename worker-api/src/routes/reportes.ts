import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { and, desc, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import { withDb } from '../db/client';
import {
  auditoria,
  cargaDistribucion,
  categoria,
  cliente,
  liquidacion,
  liquidacionDetalle,
  movimientoKardex,
  producto,
  proforma,
  stockSaldo,
  ubicacion,
  usuario,
  vehiculo,
} from '../db/schema';
import { authMiddleware, requireRoles } from '../middleware/auth';
import { parseQueryParams, uuidCustomSchema } from '../middleware/validate';
import { ROLES, type AppContext } from '../types/env';

const FORMULA_PREFIX_REGEX = /^[=+\-@\t\r]/;

/**
 * Neutraliza ataques de CSV Formula Injection (OWASP) antes de abrir en Excel.
 * Si un texto comienza con =, +, -, @, tab o CR (y no es un número negativo válido),
 * antepone comilla simple para evitar ejecución de fórmulas.
 */
export function sanitizarCeldaCSV(valor: unknown): string {
  if (valor === null || valor === undefined) return '';
  const str = valor instanceof Date ? valor.toISOString() : String(valor);
  const esNumeroNegativo = /^-\d+(\.\d+)?$/.test(str);
  const seguro =
    !esNumeroNegativo && FORMULA_PREFIX_REGEX.test(str) ? `'${str}` : str;
  const escapado = seguro.replace(/"/g, '""');
  return `"${escapado}"`;
}

export function convertirACSV<T extends Record<string, unknown>>(
  datos: T[],
  columnas: Array<{ header: string; key: keyof T & string }>,
): string {
  const encabezado = columnas.map((c) => sanitizarCeldaCSV(c.header)).join(',');
  const filas = datos.map((row) =>
    columnas.map((c) => sanitizarCeldaCSV(row[c.key])).join(','),
  );
  // BOM UTF-8 para compatibilidad perfecta con tildes y ñ en Excel
  return `\uFEFF${[encabezado, ...filas].join('\r\n')}`;
}

function enviarCSV(c: Context, csv: string, filename: string) {
  c.header('Content-Type', 'text/csv; charset=utf-8');
  c.header('Content-Disposition', `attachment; filename="${filename}"`);
  return c.body(csv);
}

const stockQuerySchema = z.object({
  ubicacion_id: uuidCustomSchema.optional(),
  categoria_id: uuidCustomSchema.optional(),
  solo_con_stock: z.enum(['true', 'false']).optional(),
  formato: z.enum(['json', 'csv']).optional().default('json'),
});

const movimientosQuerySchema = z.object({
  ubicacion_id: uuidCustomSchema.optional(),
  producto_id: uuidCustomSchema.optional(),
  usuario_id: uuidCustomSchema.optional(),
  tipo: z.string().trim().optional(),
  fecha_desde: z.string().trim().optional(),
  fecha_hasta: z.string().trim().optional(),
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(200).optional().default(100),
  formato: z.enum(['json', 'csv']).optional().default('json'),
});

const menorStockQuerySchema = z.object({
  ubicacion_id: uuidCustomSchema.optional(),
  umbral: z.coerce.number().min(0).optional(),
  formato: z.enum(['json', 'csv']).optional().default('json'),
});

const despachosQuerySchema = z.object({
  ubicacion_id: uuidCustomSchema.optional(),
  cliente_id: uuidCustomSchema.optional(),
  estado: z.string().trim().optional(),
  fecha_desde: z.string().trim().optional(),
  fecha_hasta: z.string().trim().optional(),
  formato: z.enum(['json', 'csv']).optional().default('json'),
});

const conciliacionQuerySchema = z.object({
  ubicacion_id: uuidCustomSchema.optional(),
  formato: z.enum(['json', 'csv']).optional().default('json'),
});

const distribucionRutasQuerySchema = z.object({
  trabajador_id: uuidCustomSchema.optional(),
  vehiculo_id: uuidCustomSchema.optional(),
  estado: z.enum(['CONCILIADA', 'OBSERVADA']).optional(),
  fecha_desde: z.string().trim().optional(),
  fecha_hasta: z.string().trim().optional(),
  formato: z.enum(['json', 'csv']).optional().default('json'),
});

const auditoriaDistQuerySchema = z.object({
  entidad: z.string().trim().optional(),
  usuario_id: uuidCustomSchema.optional(),
  fecha_desde: z.string().trim().optional(),
  fecha_hasta: z.string().trim().optional(),
  limit: z.coerce.number().int().min(1).max(500).optional().default(100),
  formato: z.enum(['json', 'csv']).optional().default('json'),
});

export const reportesRoutes = new Hono<AppContext>();

// RBAC estricto en TODOS los reportes gerenciales (cierra brecha de seguridad: VENDEDOR -> 403)
reportesRoutes.use(
  '*',
  authMiddleware,
  requireRoles(
    ROLES.ADMINISTRADOR_PROPIETARIO,
    ROLES.ADMINISTRADOR_SECUNDARIO,
    ROLES.OPERADOR_ALMACEN,
  ),
);

// 1. GET /api/reportes/stock-almacen
reportesRoutes.get('/stock-almacen', async (c) => {
  const query = parseQueryParams(c, stockQuerySchema);

  const items = await withDb(c.env, async (db) => {
    const conditions = [eq(producto.activo, true)];
    if (query.ubicacion_id) conditions.push(eq(stockSaldo.ubicacionId, query.ubicacion_id));
    if (query.categoria_id) conditions.push(eq(producto.categoriaId, query.categoria_id));

    const rows = await db
      .select({
        productoId: producto.id,
        codigo_interno: producto.codigoInterno,
        nombre: producto.nombre,
        unidad_base: producto.unidadBase,
        categoria: categoria.nombre,
        almacen_id: ubicacion.id,
        almacen_nombre: ubicacion.nombre,
        almacen_tipo: ubicacion.tipo,
        cantidad_fisica: stockSaldo.cantidadFisica,
        cantidad_reservada: stockSaldo.cantidadReservada,
      })
      .from(stockSaldo)
      .innerJoin(producto, eq(stockSaldo.productoId, producto.id))
      .innerJoin(categoria, eq(producto.categoriaId, categoria.id))
      .innerJoin(ubicacion, eq(stockSaldo.ubicacionId, ubicacion.id))
      .where(and(...conditions));

    return rows
      .map((r) => {
        const fisica = Number(r.cantidad_fisica);
        const reservada = Number(r.cantidad_reservada);
        return {
          producto_id: r.productoId,
          codigo_interno: r.codigo_interno,
          nombre: r.nombre,
          categoria: r.categoria,
          almacen_id: r.almacen_id,
          almacen_nombre: r.almacen_nombre,
          almacen_tipo: r.almacen_tipo,
          cantidad_fisica: fisica,
          cantidad_reservada: reservada,
          cantidad_disponible: Number((fisica - reservada).toFixed(3)),
          unidad_base: r.unidad_base,
        };
      })
      .filter((it) => (query.solo_con_stock === 'true' ? it.cantidad_fisica > 0 : true));
  });

  if (query.formato === 'csv') {
    const csv = convertirACSV(items, [
      { header: 'Código', key: 'codigo_interno' },
      { header: 'Producto', key: 'nombre' },
      { header: 'Categoría', key: 'categoria' },
      { header: 'Almacén', key: 'almacen_nombre' },
      { header: 'Físico', key: 'cantidad_fisica' },
      { header: 'Reservado', key: 'cantidad_reservada' },
      { header: 'Disponible', key: 'cantidad_disponible' },
      { header: 'Unidad', key: 'unidad_base' },
    ]);
    return enviarCSV(c, csv, 'reporte_stock.csv');
  }

  return c.json({ total: items.length, items });
});

// 2. GET /api/reportes/movimientos-kardex (sin límite take: 200 al exportar CSV)
reportesRoutes.get('/movimientos-kardex', async (c) => {
  const query = parseQueryParams(c, movimientosQuerySchema);

  const data = await withDb(c.env, async (db) => {
    const conditions = [];
    if (query.ubicacion_id) conditions.push(eq(movimientoKardex.ubicacionId, query.ubicacion_id));
    if (query.producto_id) conditions.push(eq(movimientoKardex.productoId, query.producto_id));
    if (query.usuario_id) conditions.push(eq(movimientoKardex.usuarioId, query.usuario_id));
    if (query.tipo) conditions.push(eq(movimientoKardex.tipo, query.tipo));
    if (query.fecha_desde) {
      conditions.push(gte(movimientoKardex.fechaOperacion, new Date(query.fecha_desde)));
    }
    if (query.fecha_hasta) {
      const hasta = new Date(query.fecha_hasta);
      hasta.setHours(23, 59, 59, 999);
      conditions.push(lte(movimientoKardex.fechaOperacion, hasta));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [{ total }] = await db
      .select({ total: sql<number>`count(*)::int` })
      .from(movimientoKardex)
      .where(whereClause);

    const baseQ = db
      .select({
        id: movimientoKardex.id,
        fecha_operacion: movimientoKardex.fechaOperacion,
        tipo: movimientoKardex.tipo,
        codigo_producto: producto.codigoInterno,
        nombre_producto: producto.nombre,
        almacen: ubicacion.nombre,
        cantidad_base: movimientoKardex.cantidadBase,
        costo_unitario: movimientoKardex.costoUnitario,
        documento_tipo: movimientoKardex.documentoTipo,
        motivo: movimientoKardex.motivo,
        usuario: usuario.nombreCompleto,
      })
      .from(movimientoKardex)
      .innerJoin(producto, eq(movimientoKardex.productoId, producto.id))
      .innerJoin(ubicacion, eq(movimientoKardex.ubicacionId, ubicacion.id))
      .innerJoin(usuario, eq(movimientoKardex.usuarioId, usuario.id))
      .where(whereClause)
      .orderBy(desc(movimientoKardex.fechaOperacion));

    const rows =
      query.formato === 'csv'
        ? await baseQ
        : await baseQ.limit(query.limit).offset((query.page - 1) * query.limit);

    const items = rows.map((r) => ({
      ...r,
      cantidad_base: Number(r.cantidad_base),
      costo_unitario: r.costo_unitario !== null ? Number(r.costo_unitario) : null,
    }));

    return {
      total,
      pagina: query.page,
      limite: query.limit,
      total_paginas: Math.ceil(total / query.limit),
      items,
    };
  });

  if (query.formato === 'csv') {
    const csv = convertirACSV(data.items, [
      { header: 'Fecha', key: 'fecha_operacion' },
      { header: 'Tipo', key: 'tipo' },
      { header: 'Código', key: 'codigo_producto' },
      { header: 'Producto', key: 'nombre_producto' },
      { header: 'Almacén', key: 'almacen' },
      { header: 'Cantidad', key: 'cantidad_base' },
      { header: 'Costo Unitario', key: 'costo_unitario' },
      { header: 'Documento', key: 'documento_tipo' },
      { header: 'Motivo', key: 'motivo' },
      { header: 'Usuario', key: 'usuario' },
    ]);
    return enviarCSV(c, csv, 'reporte_kardex.csv');
  }

  return c.json(data);
});

// 3. GET /api/reportes/menor-stock (usa producto.stock_minimo de migración 006 o umbral explícito)
reportesRoutes.get('/menor-stock', async (c) => {
  const query = parseQueryParams(c, menorStockQuerySchema);

  const items = await withDb(c.env, async (db) => {
    const conditions = [eq(producto.activo, true)];
    if (query.ubicacion_id) conditions.push(eq(stockSaldo.ubicacionId, query.ubicacion_id));

    const rows = await db
      .select({
        producto_id: producto.id,
        codigo_interno: producto.codigoInterno,
        nombre: producto.nombre,
        stock_minimo: producto.stockMinimo,
        categoria: categoria.nombre,
        almacen: ubicacion.nombre,
        cantidad_fisica: stockSaldo.cantidadFisica,
        cantidad_reservada: stockSaldo.cantidadReservada,
      })
      .from(stockSaldo)
      .innerJoin(producto, eq(stockSaldo.productoId, producto.id))
      .innerJoin(categoria, eq(producto.categoriaId, categoria.id))
      .innerJoin(ubicacion, eq(stockSaldo.ubicacionId, ubicacion.id))
      .where(and(...conditions));

    return rows
      .map((r) => {
        const fisica = Number(r.cantidad_fisica);
        const disponible = Number((fisica - Number(r.cantidad_reservada)).toFixed(3));
        const umbralEfectivo = query.umbral ?? Number(r.stock_minimo);
        const estado_alerta =
          disponible <= 0 ? 'AGOTADO' : disponible <= umbralEfectivo ? 'STOCK_BAJO' : 'NORMAL';
        return {
          producto_id: r.producto_id,
          codigo_interno: r.codigo_interno,
          nombre: r.nombre,
          categoria: r.categoria,
          almacen: r.almacen,
          stock_minimo: umbralEfectivo,
          cantidad_fisica: fisica,
          cantidad_disponible: disponible,
          estado_alerta,
        };
      })
      .filter((it) => it.estado_alerta !== 'NORMAL')
      .sort((a, b) => a.cantidad_disponible - b.cantidad_disponible);
  });

  if (query.formato === 'csv') {
    const csv = convertirACSV(items, [
      { header: 'Código', key: 'codigo_interno' },
      { header: 'Producto', key: 'nombre' },
      { header: 'Categoría', key: 'categoria' },
      { header: 'Almacén', key: 'almacen' },
      { header: 'Físico', key: 'cantidad_fisica' },
      { header: 'Disponible', key: 'cantidad_disponible' },
      { header: 'Alerta', key: 'estado_alerta' },
    ]);
    return enviarCSV(c, csv, 'reporte_menor_stock.csv');
  }

  return c.json({ total: items.length, items });
});

// 4. GET /api/reportes/despachos
reportesRoutes.get('/despachos', async (c) => {
  const query = parseQueryParams(c, despachosQuerySchema);

  const items = await withDb(c.env, async (db) => {
    const conditions = [];
    if (query.ubicacion_id) conditions.push(eq(proforma.ubicacionId, query.ubicacion_id));
    if (query.cliente_id) conditions.push(eq(proforma.clienteId, query.cliente_id));
    if (query.estado) conditions.push(eq(proforma.estado, query.estado));
    if (query.fecha_desde) conditions.push(gte(proforma.creadoEn, new Date(query.fecha_desde)));
    if (query.fecha_hasta) {
      const hasta = new Date(query.fecha_hasta);
      hasta.setHours(23, 59, 59, 999);
      conditions.push(lte(proforma.creadoEn, hasta));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const rows = await db
      .select({
        id: proforma.id,
        numero: proforma.numero,
        estado: proforma.estado,
        fecha_despacho: proforma.actualizadoEn,
        cliente: cliente.razonSocial,
        almacen: ubicacion.nombre,
        vendedor: usuario.nombreCompleto,
        total: proforma.total,
        total_unidades_base: sql<string>`COALESCE((SELECT SUM(cantidad_total_base) FROM proforma_detalle pd WHERE pd.proforma_id = ${proforma.id}), 0)`,
      })
      .from(proforma)
      .innerJoin(cliente, eq(proforma.clienteId, cliente.id))
      .innerJoin(ubicacion, eq(proforma.ubicacionId, ubicacion.id))
      .innerJoin(usuario, eq(proforma.creadoPor, usuario.id))
      .where(whereClause)
      .orderBy(desc(proforma.creadoEn));

    return rows.map((r) => ({
      ...r,
      total: Number(r.total),
      total_unidades_base: Number(r.total_unidades_base),
    }));
  });

  if (query.formato === 'csv') {
    const csv = convertirACSV(items, [
      { header: 'Número', key: 'numero' },
      { header: 'Fecha Despacho', key: 'fecha_despacho' },
      { header: 'Cliente', key: 'cliente' },
      { header: 'Almacén', key: 'almacen' },
      { header: 'Vendedor', key: 'vendedor' },
      { header: 'Unidades Base', key: 'total_unidades_base' },
      { header: 'Total Soles', key: 'total' },
    ]);
    return enviarCSV(c, csv, 'reporte_despachos.csv');
  }

  return c.json({ total: items.length, items });
});

// 5. GET /api/reportes/conciliacion (FULL OUTER JOIN real entre stock_saldo y movimiento_kardex)
reportesRoutes.get('/conciliacion', async (c) => {
  const query = parseQueryParams(c, conciliacionQuerySchema);

  const data = await withDb(c.env, async (db) => {
    const filtroUbicacion = query.ubicacion_id
      ? sql`WHERE COALESCE(s.ubicacion_id, k.ubicacion_id) = ${query.ubicacion_id}::uuid`
      : sql``;

    const res = await db.execute<{
      producto_id: string;
      codigo_interno: string;
      nombre_producto: string;
      almacen_id: string;
      almacen_nombre: string;
      almacen_tipo: string;
      saldo_fisico: string;
      total_kardex: string;
      discrepancia: string;
    }>(sql`
      WITH kardex_agg AS (
        SELECT producto_id, ubicacion_id, COALESCE(SUM(cantidad_base), 0) AS total_kardex
        FROM movimiento_kardex
        GROUP BY producto_id, ubicacion_id
      )
      SELECT
        COALESCE(s.producto_id, k.producto_id) AS producto_id,
        p.codigo_interno,
        p.nombre AS nombre_producto,
        COALESCE(s.ubicacion_id, k.ubicacion_id) AS almacen_id,
        u.nombre AS almacen_nombre,
        u.tipo AS almacen_tipo,
        COALESCE(s.cantidad_fisica, 0)::text AS saldo_fisico,
        COALESCE(k.total_kardex, 0)::text AS total_kardex,
        ROUND(COALESCE(s.cantidad_fisica, 0) - COALESCE(k.total_kardex, 0), 3)::text AS discrepancia
      FROM stock_saldo s
      FULL OUTER JOIN kardex_agg k
        ON s.producto_id = k.producto_id AND s.ubicacion_id = k.ubicacion_id
      INNER JOIN producto p ON p.id = COALESCE(s.producto_id, k.producto_id)
      INNER JOIN ubicacion u ON u.id = COALESCE(s.ubicacion_id, k.ubicacion_id)
      ${filtroUbicacion}
      ORDER BY ABS(COALESCE(s.cantidad_fisica, 0) - COALESCE(k.total_kardex, 0)) DESC, p.nombre ASC
    `);

    const items = res.rows.map((r) => {
      const disc = Number(r.discrepancia);
      return {
        producto_id: r.producto_id,
        codigo_interno: r.codigo_interno,
        nombre_producto: r.nombre_producto,
        almacen_id: r.almacen_id,
        almacen_nombre: r.almacen_nombre,
        almacen_tipo: r.almacen_tipo,
        saldo_fisico: Number(r.saldo_fisico),
        total_kardex: Number(r.total_kardex),
        discrepancia: disc,
        estado: Math.abs(disc) < 0.001 ? 'CONCILIADO' : 'DISCREPANCIA',
      };
    });

    const totalDiscrepancias = items.filter((i) => i.estado === 'DISCREPANCIA').length;
    return {
      conciliado: totalDiscrepancias === 0,
      estado_global: totalDiscrepancias === 0 ? 'CONCILIADO_OK' : 'DISCREPANCIAS_DETECTADAS',
      total_registros: items.length,
      total_discrepancias: totalDiscrepancias,
      items,
    };
  });

  if (query.formato === 'csv') {
    const csv = convertirACSV(data.items, [
      { header: 'Código', key: 'codigo_interno' },
      { header: 'Producto', key: 'nombre_producto' },
      { header: 'Almacén', key: 'almacen_nombre' },
      { header: 'Saldo Físico', key: 'saldo_fisico' },
      { header: 'Total Kárdex', key: 'total_kardex' },
      { header: 'Discrepancia', key: 'discrepancia' },
      { header: 'Estado Conciliación', key: 'estado' },
    ]);
    return enviarCSV(c, csv, 'auditoria_conciliacion.csv');
  }

  return c.json(data);
});

// 6. GET /api/reportes/distribucion/resumen-rutas
reportesRoutes.get('/distribucion/resumen-rutas', async (c) => {
  const query = parseQueryParams(c, distribucionRutasQuerySchema);

  const rutas = await withDb(c.env, async (db) => {
    const conditions = [];
    if (query.estado) conditions.push(eq(liquidacion.estado, query.estado));
    if (query.trabajador_id) conditions.push(eq(cargaDistribucion.trabajadorId, query.trabajador_id));
    if (query.vehiculo_id) conditions.push(eq(cargaDistribucion.vehiculoId, query.vehiculo_id));
    if (query.fecha_desde) {
      conditions.push(gte(liquidacion.fechaLiquidacion, new Date(query.fecha_desde)));
    }
    if (query.fecha_hasta) {
      const hasta = new Date(query.fecha_hasta);
      hasta.setHours(23, 59, 59, 999);
      conditions.push(lte(liquidacion.fechaLiquidacion, hasta));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const rows = await db
      .select({
        liq: liquidacion,
        carga: cargaDistribucion,
        conductor: usuario.nombreCompleto,
        placa: vehiculo.placa,
        almacen: ubicacion.nombre,
      })
      .from(liquidacion)
      .innerJoin(cargaDistribucion, eq(liquidacion.cargaDistribucionId, cargaDistribucion.id))
      .innerJoin(usuario, eq(cargaDistribucion.trabajadorId, usuario.id))
      .innerJoin(vehiculo, eq(cargaDistribucion.vehiculoId, vehiculo.id))
      .innerJoin(ubicacion, eq(cargaDistribucion.almacenOrigenId, ubicacion.id))
      .where(whereClause)
      .orderBy(desc(liquidacion.fechaLiquidacion));

    const liqIds = rows.map((r) => r.liq.id);
    const detalles =
      liqIds.length > 0
        ? await db
            .select()
            .from(liquidacionDetalle)
            .where(inArray(liquidacionDetalle.liquidacionId, liqIds))
        : [];

    return rows.map((r) => {
      const dets = detalles.filter((d) => d.liquidacionId === r.liq.id);
      const total_cargado = dets.reduce((a, d) => a + Number(d.cantidadCargada), 0);
      const total_vendido = dets.reduce((a, d) => a + Number(d.cantidadVendida), 0);
      const total_retornado = dets.reduce((a, d) => a + Number(d.cantidadRetornada), 0);
      const total_diferencia = dets.reduce((a, d) => a + Number(d.diferencia), 0);
      const efectividad = total_cargado > 0 ? Number(((total_vendido / total_cargado) * 100).toFixed(2)) : 0;

      return {
        liquidacion_id: r.liq.id,
        codigo_liquidacion: r.liq.codigo,
        codigo_carga: r.carga.codigo,
        fecha_liquidacion: r.liq.fechaLiquidacion,
        conductor: r.conductor,
        vehiculo_placa: r.placa,
        almacen_origen: r.almacen,
        total_cargado: Number(total_cargado.toFixed(3)),
        total_vendido: Number(total_vendido.toFixed(3)),
        total_retornado: Number(total_retornado.toFixed(3)),
        total_diferencia: Number(total_diferencia.toFixed(3)),
        efectividad_porcentaje: efectividad,
        total_vendido_soles: Number(r.liq.totalVendido),
        total_cobrado_soles: Number(r.liq.totalCobrado),
        diferencia_dinero_soles: Number(r.liq.diferenciaDinero),
        estado: r.liq.estado,
      };
    });
  });

  if (query.formato === 'csv') {
    const csv = convertirACSV(rutas, [
      { header: 'Código Liquidación', key: 'codigo_liquidacion' },
      { header: 'Código Carga', key: 'codigo_carga' },
      { header: 'Fecha Liquidación', key: 'fecha_liquidacion' },
      { header: 'Conductor', key: 'conductor' },
      { header: 'Placa Vehículo', key: 'vehiculo_placa' },
      { header: 'Almacén Origen', key: 'almacen_origen' },
      { header: 'Total Cargado', key: 'total_cargado' },
      { header: 'Total Vendido', key: 'total_vendido' },
      { header: 'Total Retornado', key: 'total_retornado' },
      { header: 'Diferencia', key: 'total_diferencia' },
      { header: 'Efectividad (%)', key: 'efectividad_porcentaje' },
      { header: 'Total Vendido (S/)', key: 'total_vendido_soles' },
      { header: 'Total Cobrado (S/)', key: 'total_cobrado_soles' },
      { header: 'Diferencia Dinero (S/)', key: 'diferencia_dinero_soles' },
      { header: 'Estado', key: 'estado' },
    ]);
    return enviarCSV(c, csv, 'reporte_resumen_rutas.csv');
  }

  return c.json({ total: rutas.length, rutas });
});

// 7. GET /api/reportes/distribucion/incidencias
reportesRoutes.get('/distribucion/incidencias', async (c) => {
  const query = parseQueryParams(c, distribucionRutasQuerySchema);

  const items = await withDb(c.env, async (db) => {
    const conditions = [eq(liquidacion.estado, 'OBSERVADA')];
    if (query.trabajador_id) conditions.push(eq(cargaDistribucion.trabajadorId, query.trabajador_id));
    if (query.vehiculo_id) conditions.push(eq(cargaDistribucion.vehiculoId, query.vehiculo_id));
    if (query.fecha_desde) {
      conditions.push(gte(liquidacion.fechaLiquidacion, new Date(query.fecha_desde)));
    }
    if (query.fecha_hasta) {
      const hasta = new Date(query.fecha_hasta);
      hasta.setHours(23, 59, 59, 999);
      conditions.push(lte(liquidacion.fechaLiquidacion, hasta));
    }

    const rows = await db
      .select({
        liq: liquidacion,
        carga: cargaDistribucion,
        conductor: usuario.nombreCompleto,
        placa: vehiculo.placa,
      })
      .from(liquidacion)
      .innerJoin(cargaDistribucion, eq(liquidacion.cargaDistribucionId, cargaDistribucion.id))
      .innerJoin(usuario, eq(cargaDistribucion.trabajadorId, usuario.id))
      .innerJoin(vehiculo, eq(cargaDistribucion.vehiculoId, vehiculo.id))
      .where(and(...conditions))
      .orderBy(desc(liquidacion.fechaLiquidacion));

    const liqIds = rows.map((r) => r.liq.id);
    const detalles =
      liqIds.length > 0
        ? await db
            .select()
            .from(liquidacionDetalle)
            .where(inArray(liquidacionDetalle.liquidacionId, liqIds))
        : [];

    return rows.map((r) => {
      const afectados = detalles.filter(
        (d) => d.liquidacionId === r.liq.id && Math.abs(Number(d.diferencia)) > 0.0001,
      );
      const difDinero = Number(r.liq.diferenciaDinero);
      const tipo_incidencia =
        afectados.length > 0 && Math.abs(difDinero) >= 0.01
          ? 'MIXTA'
          : afectados.length > 0
            ? 'INVENTARIO'
            : 'DINERO';

      return {
        liquidacion_id: r.liq.id,
        codigo_liquidacion: r.liq.codigo,
        codigo_carga: r.carga.codigo,
        fecha_liquidacion: r.liq.fechaLiquidacion,
        conductor: r.conductor,
        vehiculo_placa: r.placa,
        liquidador: r.liq.usuarioLiquidadorId,
        tipo_incidencia,
        total_vendido: Number(r.liq.totalVendido),
        total_cobrado: Number(r.liq.totalCobrado),
        diferencia_dinero: difDinero,
        saldo_pendiente: difDinero < 0 ? Math.abs(difDinero) : 0,
        cantidad_items_afectados: afectados.length,
        observaciones: r.liq.observaciones ?? '',
      };
    });
  });

  if (query.formato === 'csv') {
    const csv = convertirACSV(items, [
      { header: 'Código Liquidación', key: 'codigo_liquidacion' },
      { header: 'Código Carga', key: 'codigo_carga' },
      { header: 'Fecha Liquidación', key: 'fecha_liquidacion' },
      { header: 'Conductor', key: 'conductor' },
      { header: 'Placa Vehículo', key: 'vehiculo_placa' },
      { header: 'Tipo Incidencia', key: 'tipo_incidencia' },
      { header: 'Total Vendido (S/)', key: 'total_vendido' },
      { header: 'Total Cobrado (S/)', key: 'total_cobrado' },
      { header: 'Diferencia Dinero (S/)', key: 'diferencia_dinero' },
      { header: 'Saldo Pendiente (S/)', key: 'saldo_pendiente' },
      { header: 'Ítems Afectados', key: 'cantidad_items_afectados' },
      { header: 'Observaciones', key: 'observaciones' },
    ]);
    return enviarCSV(c, csv, 'reporte_incidencias_distribucion.csv');
  }

  return c.json({ total: items.length, items });
});

// 8. GET /api/reportes/distribucion/auditoria
reportesRoutes.get('/distribucion/auditoria', async (c) => {
  const query = parseQueryParams(c, auditoriaDistQuerySchema);

  const items = await withDb(c.env, async (db) => {
    const entidadesDist = [
      'vehiculo',
      'carga_distribucion',
      'liquidacion',
      'operacion_sincronizada',
      'dispositivo_movil',
    ];
    const conditions = [
      query.entidad
        ? eq(auditoria.entidad, query.entidad)
        : inArray(auditoria.entidad, entidadesDist),
    ];
    if (query.usuario_id) conditions.push(eq(auditoria.usuarioId, query.usuario_id));
    if (query.fecha_desde) conditions.push(gte(auditoria.fecha, new Date(query.fecha_desde)));
    if (query.fecha_hasta) {
      const hasta = new Date(query.fecha_hasta);
      hasta.setHours(23, 59, 59, 999);
      conditions.push(lte(auditoria.fecha, hasta));
    }

    const baseQ = db
      .select({
        id: auditoria.id,
        fecha: auditoria.fecha,
        entidad: auditoria.entidad,
        accion: auditoria.accion,
        registro_id: auditoria.registroId,
        ip_origen: auditoria.ipOrigen,
        valor_nuevo: auditoria.valorNuevo,
        usuario_nombre: usuario.nombreCompleto,
        usuario_rol: usuario.rol,
      })
      .from(auditoria)
      .leftJoin(usuario, eq(auditoria.usuarioId, usuario.id))
      .where(and(...conditions))
      .orderBy(desc(auditoria.fecha));

    const rows = query.formato === 'csv' ? await baseQ : await baseQ.limit(query.limit);

    return rows.map((r) => ({
      id: r.id,
      fecha: r.fecha,
      entidad: r.entidad,
      accion: r.accion,
      descripcion: `${r.accion} en ${r.entidad}`,
      usuario_nombre: r.usuario_nombre ?? 'Sistema',
      usuario_rol: r.usuario_rol ?? '-',
      ip_origen: r.ip_origen ?? '-',
      registro_id: r.registro_id,
    }));
  });

  if (query.formato === 'csv') {
    const csv = convertirACSV(items, [
      { header: 'Fecha', key: 'fecha' },
      { header: 'Entidad', key: 'entidad' },
      { header: 'Acción', key: 'accion' },
      { header: 'Descripción', key: 'descripcion' },
      { header: 'Usuario', key: 'usuario_nombre' },
      { header: 'Rol', key: 'usuario_rol' },
      { header: 'IP Origen', key: 'ip_origen' },
      { header: 'Registro ID', key: 'registro_id' },
    ]);
    return enviarCSV(c, csv, 'reporte_auditoria_distribucion.csv');
  }

  return c.json({ total: items.length, items });
});
