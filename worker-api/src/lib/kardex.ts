import { sql } from 'drizzle-orm';
import type { DbClient, DbTransaction } from '../db/client';
import { movimientoKardex } from '../db/schema';

export const TIPOS_MOVIMIENTO_KARDEX = [
  'ENTRADA',
  'ENTRADA_COMPRA',
  'INVENTARIO_INICIAL',
  'SALIDA',
  'TRASLADO_SALIDA',
  'TRASLADO_ENTRADA',
  'AJUSTE',
  'MERMA_BAJA',
  'ASIGNACION_DISTRIBUCION',
  'VENTA_RUTA',
  'DEVOLUCION_RUTA',
  'SOBRANTE_RUTA',
  'RETORNO_DISTRIBUCION',
  'ANULACION',
  'ANULACION_DESPACHO',
] as const;

export type TipoMovimientoKardex = (typeof TIPOS_MOVIMIENTO_KARDEX)[number];

export interface RegistrarMovimientoKardexParams {
  id?: string;
  producto_id: string;
  ubicacion_id: string;
  tipo: TipoMovimientoKardex;
  cantidad_base: number;
  costo_unitario?: number | null;
  documento_tipo?: string | null;
  documento_id?: string | null;
  movimiento_ref_id?: string | null;
  lote_id?: string | null;
  motivo?: string | null;
  usuario_id: string;
  dispositivo_id?: string | null;
  fecha_operacion?: Date;
}

/**
 * Calcula en PostgreSQL el costo unitario promedio ponderado vigente para un producto
 * en una ubicación específica, sin cargar el historial completo en memoria del Worker.
 */
export async function obtenerCostoPromedioVigente(
  executor: DbClient | DbTransaction,
  productoId: string,
  ubicacionId: string,
): Promise<number> {
  const res = await executor.execute<{ costo_promedio: string | null }>(sql`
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

/**
 * Inserta un movimiento inmutable (append-only) en movimiento_kardex dentro de la transacción activa.
 * Si no se especifica costo_unitario, utiliza el costo promedio ponderado vigente en SQL.
 */
export async function registrarMovimientoKardex(
  tx: DbTransaction,
  params: RegistrarMovimientoKardexParams,
) {
  const id = params.id ?? crypto.randomUUID();

  const costoResuelto =
    params.costo_unitario !== undefined && params.costo_unitario !== null
      ? Number(params.costo_unitario)
      : await obtenerCostoPromedioVigente(tx, params.producto_id, params.ubicacion_id);

  const [created] = await tx
    .insert(movimientoKardex)
    .values({
      id,
      productoId: params.producto_id,
      ubicacionId: params.ubicacion_id,
      tipo: params.tipo,
      cantidadBase: Number(params.cantidad_base).toFixed(3),
      costoUnitario: Number(costoResuelto).toFixed(4),
      documentoTipo: params.documento_tipo ?? null,
      documentoId: params.documento_id ?? null,
      movimientoRefId: params.movimiento_ref_id ?? null,
      loteId: params.lote_id ?? null,
      motivo: params.motivo?.trim() || null,
      usuarioId: params.usuario_id,
      dispositivoId: params.dispositivo_id ?? null,
      fechaOperacion: params.fecha_operacion ?? new Date(),
    })
    .returning();

  return created;
}
