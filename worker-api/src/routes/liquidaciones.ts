import { Hono } from 'hono';
import { z } from 'zod';
import { and, desc, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import { withDb, type DbClient, type DbTransaction } from '../db/client';
import {
  cargaDetalle,
  cargaDistribucion,
  liquidacion,
  liquidacionDetalle,
  movimientoKardex,
  operacionSincronizada,
  presentacion,
  producto,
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

export const liquidacionItemSchema = z.object({
  producto_id: uuidCustomSchema,
  presentacion_id: uuidCustomSchema.optional().nullable(),
  cantidad_vendida: z.coerce.number().min(0),
  cantidad_retornada: z.coerce.number().min(0),
  precio_unitario_promedio: z.coerce.number().min(0).optional().default(0),
  justificacion: z.string().trim().max(500).optional().nullable(),
});

export const crearLiquidacionSchema = z.object({
  carga_distribucion_id: uuidCustomSchema,
  total_cobrado: z.coerce.number().min(0),
  observaciones: z.string().trim().max(500).optional().nullable(),
  items: z.array(liquidacionItemSchema).min(1, 'Debe reportar al menos un producto.'),
});

const consultarLiquidacionesQuerySchema = z.object({
  estado: z.enum(['CONCILIADA', 'OBSERVADA']).optional(),
  trabajador_id: uuidCustomSchema.optional(),
  vehiculo_id: uuidCustomSchema.optional(),
  fecha_desde: z.string().trim().optional(),
  fecha_hasta: z.string().trim().optional(),
  limit: z.coerce.number().int().min(1).max(100).optional().default(50),
  offset: z.coerce.number().int().min(0).optional().default(0),
});

export interface PlanLiquidacionItem {
  diferencia: number;
  ajusteSobrantePrevio: number;
  ajusteFaltante: number;
  ventaNetaADescontar: number;
  yaVendidoSync: number;
}

/**
 * Ecuación matemática blindada para liquidación sin doble descuento ni stock negativo intermedio:
 * - diferencia = cargada - (vendida + retornada)
 * - Si diferencia < 0 (sobrante): primero se aplica ajusteSobrantePrevio (+|diferencia|) en bodega_movil.
 * - Solo se descuenta de bodega_movil la venta neta pendiente: ventaNetaADescontar = vendida - yaVendidoSync.
 * - Invariante: (cargada - yaVendidoSync) + ajusteSobrantePrevio - ventaNetaADescontar - retornada - ajusteFaltante = 0.
 */
export function calcularPlanLiquidacionItem(params: {
  cantidadCargada: number;
  cantidadVendidaReportada: number;
  cantidadRetornada: number;
  yaVendidoSync: number;
}): PlanLiquidacionItem {
  const diferencia = Number(
    (params.cantidadCargada - (params.cantidadVendidaReportada + params.cantidadRetornada)).toFixed(3),
  );
  const ajusteSobrantePrevio = diferencia < -0.0001 ? Number(Math.abs(diferencia).toFixed(3)) : 0;
  const ajusteFaltante = diferencia > 0.0001 ? Number(diferencia.toFixed(3)) : 0;
  const ventaNetaADescontar = Number(
    (params.cantidadVendidaReportada - params.yaVendidoSync).toFixed(3),
  );

  return {
    diferencia,
    ajusteSobrantePrevio,
    ajusteFaltante,
    ventaNetaADescontar,
    yaVendidoSync: Number(params.yaVendidoSync.toFixed(3)),
  };
}

export interface ResumenSyncCarga {
  porProducto: Map<string, { cantidadVendida: number; montoVendido: number; precioPromedio: number }>;
  totalVendidoSync: number;
  totalCobradoSync: number;
  operacionesCount: number;
}

/**
 * Extrae las ventas ya sincronizadas y aplicadas desde la App Móvil para una carga.
 * Contrato compartido con Dev 2 (Manuel) en `operacion_sincronizada.datos_operacion`.
 */
export async function obtenerResumenVentasSincronizadas(
  executor: DbClient | DbTransaction,
  cargaId: string,
): Promise<ResumenSyncCarga> {
  const ops = await executor
    .select({
      datosOperacion: operacionSincronizada.datosOperacion,
    })
    .from(operacionSincronizada)
    .where(
      and(
        eq(operacionSincronizada.cargaDistribucionId, cargaId),
        eq(operacionSincronizada.tipoOperacion, 'VENTA'),
        inArray(operacionSincronizada.estadoSync, ['APLICADA', 'RESUELTA_APROBADA']),
      ),
    );

  const porProducto = new Map<
    string,
    { cantidadVendida: number; montoVendido: number; precioPromedio: number }
  >();
  let totalVendidoSync = 0;
  let totalCobradoSync = 0;

  for (const op of ops) {
    const data = op.datosOperacion as Record<string, unknown> | null;
    if (!data) continue;

    const cobrado = Number(data.monto_cobrado ?? data.total ?? 0);
    if (Number.isFinite(cobrado) && cobrado > 0) {
      totalCobradoSync += cobrado;
    }

    const items = Array.isArray(data.items) ? (data.items as Array<Record<string, unknown>>) : [];
    for (const it of items) {
      const prodId = typeof it.producto_id === 'string' ? it.producto_id : null;
      const cant = Number(it.cantidad_base ?? it.cantidad ?? 0);
      const precio = Number(it.precio_unitario ?? 0);
      const sub = Number(it.subtotal ?? cant * precio);

      if (!prodId || !Number.isFinite(cant) || cant <= 0) continue;

      const prev = porProducto.get(prodId) ?? {
        cantidadVendida: 0,
        montoVendido: 0,
        precioPromedio: 0,
      };
      const nuevaCant = Number((prev.cantidadVendida + cant).toFixed(3));
      const nuevoMonto = Number((prev.montoVendido + (Number.isFinite(sub) ? sub : 0)).toFixed(2));
      porProducto.set(prodId, {
        cantidadVendida: nuevaCant,
        montoVendido: nuevoMonto,
        precioPromedio: nuevaCant > 0 ? Number((nuevoMonto / nuevaCant).toFixed(4)) : 0,
      });
      totalVendidoSync += Number.isFinite(sub) ? sub : 0;
    }
  }

  return {
    porProducto,
    totalVendidoSync: Number(totalVendidoSync.toFixed(2)),
    totalCobradoSync: Number(totalCobradoSync.toFixed(2)),
    operacionesCount: ops.length,
  };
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

function validarPropiedadLiquidacion(trabajadorId: string, user: AuthUser): void {
  if (user.rol === ROLES.VENDEDOR && trabajadorId !== user.id) {
    throw new AppError(
      403,
      'No tiene permisos para acceder a la liquidación de otro vendedor.',
      'IDOR_FORBIDDEN',
    );
  }
}

async function obtenerLiquidacionDetallada(executor: DbClient | DbTransaction, id: string) {
  const [liq] = await executor.select().from(liquidacion).where(eq(liquidacion.id, id)).limit(1);
  if (!liq) {
    throw new AppError(404, `Liquidación con ID '${id}' no encontrada.`, 'LIQUIDATION_NOT_FOUND');
  }

  const [[carga], [liquidador], detalles] = await Promise.all([
    executor
      .select()
      .from(cargaDistribucion)
      .where(eq(cargaDistribucion.id, liq.cargaDistribucionId))
      .limit(1),
    executor
      .select({
        id: usuario.id,
        nombre_completo: usuario.nombreCompleto,
        username: usuario.username,
        rol: usuario.rol,
      })
      .from(usuario)
      .where(eq(usuario.id, liq.usuarioLiquidadorId))
      .limit(1),
    executor
      .select({
        detalle: liquidacionDetalle,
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
      .from(liquidacionDetalle)
      .innerJoin(producto, eq(liquidacionDetalle.productoId, producto.id))
      .leftJoin(presentacion, eq(liquidacionDetalle.presentacionId, presentacion.id))
      .where(eq(liquidacionDetalle.liquidacionId, id)),
  ]);

  const [[veh], [trab], [almacen], [bodega]] = await Promise.all([
    executor.select().from(vehiculo).where(eq(vehiculo.id, carga.vehiculoId)).limit(1),
    executor
      .select({
        id: usuario.id,
        nombre_completo: usuario.nombreCompleto,
        username: usuario.username,
        rol: usuario.rol,
      })
      .from(usuario)
      .where(eq(usuario.id, carga.trabajadorId))
      .limit(1),
    executor
      .select({ id: ubicacion.id, codigo: ubicacion.codigo, nombre: ubicacion.nombre })
      .from(ubicacion)
      .where(eq(ubicacion.id, carga.almacenOrigenId))
      .limit(1),
    executor
      .select({ id: ubicacion.id, codigo: ubicacion.codigo, nombre: ubicacion.nombre })
      .from(ubicacion)
      .where(eq(ubicacion.id, carga.bodegaMovilId))
      .limit(1),
  ]);

  return {
    id: liq.id,
    codigo: liq.codigo,
    carga_distribucion_id: liq.cargaDistribucionId,
    fecha_liquidacion: liq.fechaLiquidacion,
    usuario_liquidador_id: liq.usuarioLiquidadorId,
    total_vendido: Number(liq.totalVendido),
    total_cobrado: Number(liq.totalCobrado),
    diferencia_dinero: Number(liq.diferenciaDinero),
    estado: liq.estado,
    observaciones: liq.observaciones,
    creado_en: liq.creadoEn,
    usuario_liquidador: liquidador ?? null,
    carga_distribucion: {
      id: carga.id,
      codigo: carga.codigo,
      estado: carga.estado,
      fecha_salida: carga.fechaSalida,
      fecha_cierre: carga.fechaCierre,
      trabajador_id: carga.trabajadorId,
      vehiculo: veh
        ? { id: veh.id, placa: veh.placa, marca: veh.marca, modelo: veh.modelo }
        : null,
      trabajador: trab ?? null,
      almacen_origen: almacen ?? null,
      bodega_movil: bodega ?? null,
    },
    liquidacion_detalle: detalles.map((d) => ({
      id: d.detalle.id,
      producto_id: d.detalle.productoId,
      presentacion_id: d.detalle.presentacionId,
      cantidad_cargada: Number(d.detalle.cantidadCargada),
      cantidad_vendida: Number(d.detalle.cantidadVendida),
      cantidad_retornada: Number(d.detalle.cantidadRetornada),
      diferencia: Number(d.detalle.diferencia),
      justificacion: d.detalle.justificacion,
      precio_unitario_promedio: Number(d.detalle.precioUnitarioPromedio),
      subtotal_vendido: Number(d.detalle.subtotalVendido),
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

export const liquidacionesRoutes = new Hono<AppContext>();

liquidacionesRoutes.use('*', authMiddleware);

// GET /api/distribucion/liquidaciones/preparar/:cargaId (Precarga ventas móviles sincronizadas)
liquidacionesRoutes.get(
  '/liquidaciones/preparar/:cargaId',
  requireRoles(
    ROLES.ADMINISTRADOR_PROPIETARIO,
    ROLES.ADMINISTRADOR_SECUNDARIO,
    ROLES.OPERADOR_ALMACEN,
  ),
  async (c) => {
    const cargaId = parseUuidParam(c.req.param('cargaId'), 'cargaId');

    const data = await withDb(c.env, async (db) => {
      const [carga] = await db
        .select()
        .from(cargaDistribucion)
        .where(eq(cargaDistribucion.id, cargaId))
        .limit(1);

      if (!carga) {
        throw new AppError(404, `Carga '${cargaId}' no encontrada.`, 'CARGA_NOT_FOUND');
      }

      const [detalles, resumenSync] = await Promise.all([
        db
          .select({
            detalle: cargaDetalle,
            producto: {
              id: producto.id,
              codigo_interno: producto.codigoInterno,
              nombre: producto.nombre,
              unidad_base: producto.unidadBase,
            },
          })
          .from(cargaDetalle)
          .innerJoin(producto, eq(cargaDetalle.productoId, producto.id))
          .where(eq(cargaDetalle.cargaDistribucionId, cargaId)),
        obtenerResumenVentasSincronizadas(db, cargaId),
      ]);

      return {
        carga_distribucion_id: carga.id,
        codigo: carga.codigo,
        estado: carga.estado,
        operaciones_sync_aplicadas: resumenSync.operacionesCount,
        total_vendido_sync: resumenSync.totalVendidoSync,
        total_cobrado_sugerido: resumenSync.totalCobradoSync,
        items: detalles.map((d) => {
          const cargada = Number(d.detalle.cantidadTotalBase);
          const syncInfo = resumenSync.porProducto.get(d.detalle.productoId);
          const vendidaSync = syncInfo?.cantidadVendida ?? 0;
          const retornadaSugerida = Number(Math.max(0, cargada - vendidaSync).toFixed(3));
          return {
            producto_id: d.detalle.productoId,
            presentacion_id: d.detalle.presentacionId,
            producto: d.producto,
            cantidad_cargada: cargada,
            ya_vendido_sync: vendidaSync,
            cantidad_vendida_sugerida: vendidaSync,
            cantidad_retornada_sugerida: retornadaSugerida,
            precio_unitario_sugerido: syncInfo?.precioPromedio ?? 0,
          };
        }),
      };
    });

    return c.json(data);
  },
);

// POST /api/distribucion/liquidaciones
liquidacionesRoutes.post(
  '/liquidaciones',
  requireRoles(
    ROLES.ADMINISTRADOR_PROPIETARIO,
    ROLES.ADMINISTRADOR_SECUNDARIO,
    ROLES.OPERADOR_ALMACEN,
  ),
  async (c) => {
    const dto = await parseJsonBody(c, crearLiquidacionSchema);
    const user = c.get('user')!;
    const ipOrigen = c.get('clientIp');

    const created = await withDb(c.env, async (db) => {
      return db.transaction(async (tx) => {
        // 1. Bloqueo pesimista sobre la carga (impide liquidar 2 veces concurrentemente)
        const lockRes = await tx.execute<{
          id: string;
          codigo: string;
          estado: string;
          almacen_origen_id: string;
          bodega_movil_id: string;
          vehiculo_id: string;
          trabajador_id: string;
        }>(sql`
          SELECT id, codigo, estado, almacen_origen_id, bodega_movil_id, vehiculo_id, trabajador_id
          FROM carga_distribucion
          WHERE id = ${dto.carga_distribucion_id}::uuid
          FOR UPDATE
        `);

        const carga = lockRes.rows[0];
        if (!carga) {
          throw new AppError(
            404,
            `La carga de distribución '${dto.carga_distribucion_id}' no existe.`,
            'CARGA_NOT_FOUND',
          );
        }

        const [yaLiquidada] = await tx
          .select({ codigo: liquidacion.codigo })
          .from(liquidacion)
          .where(eq(liquidacion.cargaDistribucionId, carga.id))
          .limit(1);

        if (yaLiquidada) {
          throw new AppError(
            400,
            `La carga '${carga.codigo}' ya fue liquidada con código '${yaLiquidada.codigo}'.`,
            'ALREADY_LIQUIDATED',
          );
        }

        if (carga.estado !== 'EN_RUTA') {
          throw new AppError(
            400,
            `Solo se pueden liquidar cargas en estado EN_RUTA (estado actual: '${carga.estado}').`,
            'INVALID_CARGA_STATE',
          );
        }

        const [detallesCarga, resumenSync, [veh]] = await Promise.all([
          tx
            .select({
              detalle: cargaDetalle,
              producto: {
                id: producto.id,
                codigo_interno: producto.codigoInterno,
                nombre: producto.nombre,
              },
            })
            .from(cargaDetalle)
            .innerJoin(producto, eq(cargaDetalle.productoId, producto.id))
            .where(eq(cargaDetalle.cargaDistribucionId, carga.id)),
          obtenerResumenVentasSincronizadas(tx, carga.id),
          tx.select({ placa: vehiculo.placa }).from(vehiculo).where(eq(vehiculo.id, carga.vehiculo_id)).limit(1),
        ]);

        // 2. Validar ítems y ecuación fundamental
        const itemsValidados: Array<{
          productoId: string;
          productoNombre: string;
          presentacionId: string | null;
          cantidadCargada: number;
          cantidadVendida: number;
          cantidadRetornada: number;
          precioUnitarioPromedio: number;
          subtotalVendido: number;
          justificacion: string | null;
          plan: PlanLiquidacionItem;
        }> = [];

        let totalVendidoCalculado = 0;
        let hayDiferenciasFisicas = false;

        for (const dc of detallesCarga) {
          const prodId = dc.detalle.productoId;
          const cantCargada = Number(dc.detalle.cantidadTotalBase);

          const itemDto =
            dto.items.find(
              (i) =>
                i.producto_id === prodId &&
                (i.presentacion_id === dc.detalle.presentacionId ||
                  (!i.presentacion_id && !dc.detalle.presentacionId)),
            ) ?? dto.items.find((i) => i.producto_id === prodId);

          if (!itemDto) {
            throw new AppError(
              400,
              `Debe reportar la liquidación para '${dc.producto.nombre}' (${dc.producto.codigo_interno}).`,
              'MISSING_LIQUIDATION_ITEM',
            );
          }

          const yaVendidoSync = resumenSync.porProducto.get(prodId)?.cantidadVendida ?? 0;
          const plan = calcularPlanLiquidacionItem({
            cantidadCargada: cantCargada,
            cantidadVendidaReportada: itemDto.cantidad_vendida,
            cantidadRetornada: itemDto.cantidad_retornada,
            yaVendidoSync,
          });

          if (Math.abs(plan.diferencia) > 0.0001) {
            hayDiferenciasFisicas = true;
            const justif = (itemDto.justificacion ?? '').trim();
            if (justif.length < 5) {
              throw new AppError(
                400,
                `Se exige justificación de al menos 5 caracteres para la diferencia de ${plan.diferencia} en '${dc.producto.nombre}'.`,
                'JUSTIFICATION_REQUIRED',
              );
            }
          }

          const precioUnit =
            itemDto.precio_unitario_promedio > 0
              ? itemDto.precio_unitario_promedio
              : resumenSync.porProducto.get(prodId)?.precioPromedio ?? 0;
          const subtotalVendido = Number((itemDto.cantidad_vendida * precioUnit).toFixed(2));
          totalVendidoCalculado += subtotalVendido;

          itemsValidados.push({
            productoId: prodId,
            productoNombre: dc.producto.nombre,
            presentacionId: dc.detalle.presentacionId,
            cantidadCargada: cantCargada,
            cantidadVendida: itemDto.cantidad_vendida,
            cantidadRetornada: itemDto.cantidad_retornada,
            precioUnitarioPromedio: precioUnit,
            subtotalVendido,
            justificacion: itemDto.justificacion?.trim() || null,
            plan,
          });
        }

        totalVendidoCalculado = Number(totalVendidoCalculado.toFixed(2));
        const diferenciaDinero = Number((dto.total_cobrado - totalVendidoCalculado).toFixed(2));
        const estadoLiquidacion: 'CONCILIADA' | 'OBSERVADA' =
          Math.abs(diferenciaDinero) < 0.01 && !hayDiferenciasFisicas ? 'CONCILIADA' : 'OBSERVADA';

        // 3. Correlativo atómico con secuencia PostgreSQL (migración 006)
        const fechaOperacion = new Date();
        const liquidacionId = crypto.randomUUID();
        const hoyStr = fechaOperacion.toISOString().slice(0, 10).replace(/-/g, '');
        const seqRes = await tx.execute<{ val: string }>(
          sql`SELECT nextval('seq_liquidacion_correlativo')::text AS val`,
        );
        const codigoLiquidacion = `LIQ-${hoyStr}-${String(seqRes.rows[0].val).padStart(4, '0')}`;

        // 4. Movimientos de stock y Kárdex ordenados deterministamente (sin doble descuento y sin negativo en sobrante)
        const [loc1, loc2] = [carga.almacen_origen_id, carga.bodega_movil_id].sort();
        const itemsOrdenados = [...itemsValidados].sort((a, b) =>
          a.productoId.localeCompare(b.productoId),
        );
        const placa = veh?.placa ?? 'S/P';

        for (const item of itemsOrdenados) {
          const prodId = item.productoId;

          await tx.execute(sql`
            INSERT INTO stock_saldo (producto_id, ubicacion_id, cantidad_fisica, cantidad_reservada, actualizado_en)
            VALUES (${prodId}::uuid, ${loc1}::uuid, 0, 0, NOW())
            ON CONFLICT (producto_id, ubicacion_id) DO NOTHING
          `);
          await tx.execute(sql`
            INSERT INTO stock_saldo (producto_id, ubicacion_id, cantidad_fisica, cantidad_reservada, actualizado_en)
            VALUES (${prodId}::uuid, ${loc2}::uuid, 0, 0, NOW())
            ON CONFLICT (producto_id, ubicacion_id) DO NOTHING
          `);

          await tx.execute<SaldoUbicacionRow>(sql`
            SELECT ubicacion_id, cantidad_fisica, cantidad_reservada
            FROM stock_saldo
            WHERE producto_id = ${prodId}::uuid
              AND ubicacion_id IN (${loc1}::uuid, ${loc2}::uuid)
            ORDER BY ubicacion_id ASC
            FOR UPDATE
          `);

          // Costo real de inventario en bodega móvil (NO precio de venta)
          const costoReal = await obtenerCostoPromedioVigente(tx, prodId, carga.bodega_movil_id);

          // Paso A: Si hay SOBRANTE (diferencia < 0), acreditar PRIMERO para evitar negativo intermedio
          if (item.plan.ajusteSobrantePrevio > 0) {
            await tx.insert(movimientoKardex).values({
              id: crypto.randomUUID(),
              productoId: prodId,
              ubicacionId: carga.bodega_movil_id,
              tipo: 'AJUSTE',
              cantidadBase: item.plan.ajusteSobrantePrevio.toFixed(3),
              costoUnitario: costoReal.toFixed(4),
              documentoTipo: 'LIQUIDACION',
              documentoId: liquidacionId,
              motivo: `Sobrante en liquidación ${codigoLiquidacion}: ${item.justificacion}`,
              usuarioId: user.id,
              fechaOperacion,
            });
            await tx.execute(sql`
              UPDATE stock_saldo
              SET cantidad_fisica = cantidad_fisica + ${item.plan.ajusteSobrantePrevio}::numeric,
                  actualizado_en = NOW()
              WHERE producto_id = ${prodId}::uuid AND ubicacion_id = ${carga.bodega_movil_id}::uuid
            `);
          }

          // Paso B: Venta neta NO descontada aún por Sync Móvil (evita doble descuento)
          if (Math.abs(item.plan.ventaNetaADescontar) > 0.0001) {
            const deltaVenta = -item.plan.ventaNetaADescontar;
            await tx.insert(movimientoKardex).values({
              id: crypto.randomUUID(),
              productoId: prodId,
              ubicacionId: carga.bodega_movil_id,
              tipo: item.plan.ventaNetaADescontar > 0 ? 'VENTA_RUTA' : 'AJUSTE',
              cantidadBase: deltaVenta.toFixed(3),
              costoUnitario: costoReal.toFixed(4),
              documentoTipo: 'LIQUIDACION',
              documentoId: liquidacionId,
              motivo:
                item.plan.ventaNetaADescontar > 0
                  ? `Venta en ruta liquidada (neta) - Carga ${carga.codigo}`
                  : `Corrección de venta sincronizada en liquidación - Carga ${carga.codigo}`,
              usuarioId: user.id,
              fechaOperacion,
            });
            await tx.execute(sql`
              UPDATE stock_saldo
              SET cantidad_fisica = cantidad_fisica + ${deltaVenta}::numeric,
                  actualizado_en = NOW()
              WHERE producto_id = ${prodId}::uuid AND ubicacion_id = ${carga.bodega_movil_id}::uuid
            `);
          }

          // Paso C: Retorno de mercadería al almacén central (doble asiento enlazado con costo real)
          if (item.cantidadRetornada > 0) {
            const salidaId = crypto.randomUUID();
            const entradaId = crypto.randomUUID();

            await tx.insert(movimientoKardex).values([
              {
                id: salidaId,
                productoId: prodId,
                ubicacionId: carga.bodega_movil_id,
                tipo: 'RETORNO_DISTRIBUCION',
                cantidadBase: (-item.cantidadRetornada).toFixed(3),
                costoUnitario: costoReal.toFixed(4),
                documentoTipo: 'LIQUIDACION',
                documentoId: liquidacionId,
                motivo: `Retorno al almacén central - Carga ${carga.codigo}`,
                usuarioId: user.id,
                fechaOperacion,
              },
              {
                id: entradaId,
                productoId: prodId,
                ubicacionId: carga.almacen_origen_id,
                tipo: 'RETORNO_DISTRIBUCION',
                cantidadBase: item.cantidadRetornada.toFixed(3),
                costoUnitario: costoReal.toFixed(4),
                documentoTipo: 'LIQUIDACION',
                documentoId: liquidacionId,
                movimientoRefId: salidaId,
                motivo: `Retorno desde vehículo ${placa} - Carga ${carga.codigo}`,
                usuarioId: user.id,
                fechaOperacion,
              },
            ]);

            await tx.execute(sql`
              UPDATE stock_saldo
              SET cantidad_fisica = cantidad_fisica - ${item.cantidadRetornada}::numeric,
                  actualizado_en = NOW()
              WHERE producto_id = ${prodId}::uuid AND ubicacion_id = ${carga.bodega_movil_id}::uuid
            `);
            await tx.execute(sql`
              UPDATE stock_saldo
              SET cantidad_fisica = cantidad_fisica + ${item.cantidadRetornada}::numeric,
                  actualizado_en = NOW()
              WHERE producto_id = ${prodId}::uuid AND ubicacion_id = ${carga.almacen_origen_id}::uuid
            `);
          }

          // Paso D: Si hay FALTANTE (diferencia > 0), salida compensatoria en bodega_movil
          if (item.plan.ajusteFaltante > 0) {
            await tx.insert(movimientoKardex).values({
              id: crypto.randomUUID(),
              productoId: prodId,
              ubicacionId: carga.bodega_movil_id,
              tipo: 'AJUSTE',
              cantidadBase: (-item.plan.ajusteFaltante).toFixed(3),
              costoUnitario: costoReal.toFixed(4),
              documentoTipo: 'LIQUIDACION',
              documentoId: liquidacionId,
              motivo: `Faltante en liquidación ${codigoLiquidacion}: ${item.justificacion}`,
              usuarioId: user.id,
              fechaOperacion,
            });
            await tx.execute(sql`
              UPDATE stock_saldo
              SET cantidad_fisica = cantidad_fisica - ${item.plan.ajusteFaltante}::numeric,
                  actualizado_en = NOW()
              WHERE producto_id = ${prodId}::uuid AND ubicacion_id = ${carga.bodega_movil_id}::uuid
            `);
          }
        }

        // 5. Finalizar carga y registrar cabecera + detalle de liquidación
        await tx
          .update(cargaDistribucion)
          .set({ estado: 'FINALIZADA', fechaCierre: fechaOperacion })
          .where(eq(cargaDistribucion.id, carga.id));

        await tx.insert(liquidacion).values({
          id: liquidacionId,
          codigo: codigoLiquidacion,
          cargaDistribucionId: carga.id,
          fechaLiquidacion: fechaOperacion,
          usuarioLiquidadorId: user.id,
          totalVendido: totalVendidoCalculado.toFixed(2),
          totalCobrado: dto.total_cobrado.toFixed(2),
          diferenciaDinero: diferenciaDinero.toFixed(2),
          estado: estadoLiquidacion,
          observaciones: dto.observaciones || null,
        });

        await tx.insert(liquidacionDetalle).values(
          itemsValidados.map((iv) => ({
            liquidacionId,
            productoId: iv.productoId,
            presentacionId: iv.presentacionId,
            cantidadCargada: iv.cantidadCargada.toFixed(3),
            cantidadVendida: iv.cantidadVendida.toFixed(3),
            cantidadRetornada: iv.cantidadRetornada.toFixed(3),
            diferencia: iv.plan.diferencia.toFixed(3),
            justificacion: iv.justificacion,
            precioUnitarioPromedio: iv.precioUnitarioPromedio.toFixed(4),
            subtotalVendido: iv.subtotalVendido.toFixed(2),
          })),
        );

        await registrarAuditoria(tx, {
          entidad: 'liquidacion',
          registroId: liquidacionId,
          accion: 'INSERT',
          usuarioId: user.id,
          ipOrigen,
          valorNuevo: {
            codigo: codigoLiquidacion,
            carga_codigo: carga.codigo,
            estado: estadoLiquidacion,
            total_vendido: totalVendidoCalculado,
            total_cobrado: dto.total_cobrado,
            diferencia_dinero: diferenciaDinero,
            operaciones_sync_conciliadas: resumenSync.operacionesCount,
          },
        });

        return obtenerLiquidacionDetallada(tx, liquidacionId);
      });
    });

    return c.json(created, 201);
  },
);

// GET /api/distribucion/liquidaciones
liquidacionesRoutes.get('/liquidaciones', async (c) => {
  const query = parseQueryParams(c, consultarLiquidacionesQuerySchema);
  const user = c.get('user')!;

  const result = await withDb(c.env, async (db) => {
    const conditions = [];
    if (query.estado) conditions.push(eq(liquidacion.estado, query.estado));
    if (query.fecha_desde) {
      conditions.push(gte(liquidacion.fechaLiquidacion, new Date(query.fecha_desde)));
    }
    if (query.fecha_hasta) {
      conditions.push(lte(liquidacion.fechaLiquidacion, new Date(query.fecha_hasta)));
    }
    if (user.rol === ROLES.VENDEDOR) {
      conditions.push(eq(cargaDistribucion.trabajadorId, user.id));
    } else {
      if (query.trabajador_id) {
        conditions.push(eq(cargaDistribucion.trabajadorId, query.trabajador_id));
      }
      if (query.vehiculo_id) {
        conditions.push(eq(cargaDistribucion.vehiculoId, query.vehiculo_id));
      }
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [{ total }] = await db
      .select({ total: sql<number>`count(*)::int` })
      .from(liquidacion)
      .innerJoin(cargaDistribucion, eq(liquidacion.cargaDistribucionId, cargaDistribucion.id))
      .where(whereClause);

    const rows = await db
      .select({ id: liquidacion.id })
      .from(liquidacion)
      .innerJoin(cargaDistribucion, eq(liquidacion.cargaDistribucionId, cargaDistribucion.id))
      .where(whereClause)
      .orderBy(desc(liquidacion.fechaLiquidacion))
      .limit(query.limit)
      .offset(query.offset);

    const items = await Promise.all(rows.map((r) => obtenerLiquidacionDetallada(db, r.id)));
    return { total, items };
  });

  return c.json(result);
});

// GET /api/distribucion/liquidaciones/carga/:cargaId
liquidacionesRoutes.get('/liquidaciones/carga/:cargaId', async (c) => {
  const cargaId = parseUuidParam(c.req.param('cargaId'), 'cargaId');
  const user = c.get('user')!;

  const found = await withDb(c.env, async (db) => {
    const [row] = await db
      .select({ id: liquidacion.id })
      .from(liquidacion)
      .where(eq(liquidacion.cargaDistribucionId, cargaId))
      .limit(1);

    if (!row) {
      throw new AppError(404, `No existe liquidación para la carga '${cargaId}'.`, 'LIQUIDATION_NOT_FOUND');
    }
    return obtenerLiquidacionDetallada(db, row.id);
  });

  validarPropiedadLiquidacion(found.carga_distribucion.trabajador_id, user);
  return c.json(found);
});

// GET /api/distribucion/liquidaciones/:id/acta
liquidacionesRoutes.get('/liquidaciones/:id/acta', async (c) => {
  const id = parseUuidParam(c.req.param('id'));
  const user = c.get('user')!;

  const found = await withDb(c.env, (db) => obtenerLiquidacionDetallada(db, id));
  validarPropiedadLiquidacion(found.carga_distribucion.trabajador_id, user);

  return c.json({
    acta_id: found.id,
    codigo_liquidacion: found.codigo,
    fecha_liquidacion: found.fecha_liquidacion,
    estado: found.estado,
    carga: found.carga_distribucion,
    liquidador: found.usuario_liquidador,
    resumen_financiero: {
      total_vendido: found.total_vendido,
      total_cobrado: found.total_cobrado,
      diferencia_dinero: found.diferencia_dinero,
    },
    observaciones: found.observaciones,
    items: found.liquidacion_detalle,
  });
});

// GET /api/distribucion/liquidaciones/:id
liquidacionesRoutes.get('/liquidaciones/:id', async (c) => {
  const id = parseUuidParam(c.req.param('id'));
  const user = c.get('user')!;

  const found = await withDb(c.env, (db) => obtenerLiquidacionDetallada(db, id));
  validarPropiedadLiquidacion(found.carga_distribucion.trabajador_id, user);

  return c.json(found);
});
