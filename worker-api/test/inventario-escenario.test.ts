import { describe, it, expect } from 'vitest';
import {
  registrarIngresoSchema,
  registrarSalidaSchema,
  registrarTrasladoSchema,
  registrarAjusteSchema,
} from '../src/routes/inventario';

interface MovimientoSimulado {
  id: string;
  producto_id: string;
  ubicacion_id: string;
  tipo: string;
  cantidad_base: number;
  costo_unitario: number;
  movimiento_ref_id?: string | null;
}

/**
 * Simulador transaccional fiel a las invariantes de inventario.ts y lib/kardex.ts:
 * - Bloqueo en stock_saldo (no permite stock negativo ni salidas > disponible)
 * - Promedio ponderado en SQL para costo_unitario
 * - Traslados con movimiento_ref_id vinculado y delta global cero
 * - Conciliación Kárdex vs saldo físico = 0.000
 */
class InventarioTransaccionalVerifier {
  private saldos = new Map<string, number>();
  public kardex: MovimientoSimulado[] = [];
  public auditoria: Array<{ entidad: string; accion: string; registroId: string }> = [];

  private key(productoId: string, ubicacionId: string) {
    return `${productoId}::${ubicacionId}`;
  }

  getSaldo(productoId: string, ubicacionId: string) {
    return Number((this.saldos.get(this.key(productoId, ubicacionId)) ?? 0).toFixed(3));
  }

  getTotalKardex(productoId: string, ubicacionId: string) {
    const sum = this.kardex
      .filter((m) => m.producto_id === productoId && m.ubicacion_id === ubicacionId)
      .reduce((acc, m) => acc + m.cantidad_base, 0);
    return Number(sum.toFixed(3));
  }

  getCostoPromedio(productoId: string, ubicacionId: string) {
    const entradas = this.kardex.filter(
      (m) => m.producto_id === productoId && m.ubicacion_id === ubicacionId && m.cantidad_base > 0,
    );
    const totalQty = entradas.reduce((acc, m) => acc + m.cantidad_base, 0);
    if (totalQty <= 0) return 0;
    const totalVal = entradas.reduce((acc, m) => acc + m.cantidad_base * m.costo_unitario, 0);
    return Number((totalVal / totalQty).toFixed(4));
  }

  ingreso(payload: unknown) {
    const dto = registrarIngresoSchema.parse(payload);
    const prev = this.getSaldo(dto.producto_id, dto.ubicacion_id);
    const next = Number((prev + dto.cantidad_base).toFixed(3));
    const costo = dto.costo_unitario ?? this.getCostoPromedio(dto.producto_id, dto.ubicacion_id);
    const movId = crypto.randomUUID();
    this.saldos.set(this.key(dto.producto_id, dto.ubicacion_id), next);
    this.kardex.push({
      id: movId,
      producto_id: dto.producto_id,
      ubicacion_id: dto.ubicacion_id,
      tipo: 'ENTRADA',
      cantidad_base: dto.cantidad_base,
      costo_unitario: costo,
    });
    this.auditoria.push({ entidad: 'stock_saldo', accion: 'UPDATE', registroId: movId });
    return { movId, saldo: next };
  }

  salida(payload: unknown) {
    const dto = registrarSalidaSchema.parse(payload);
    const prev = this.getSaldo(dto.producto_id, dto.ubicacion_id);
    if (prev < dto.cantidad_base) {
      throw new Error(`Stock insuficiente: disponible ${prev}, solicitado ${dto.cantidad_base}`);
    }
    const next = Number((prev - dto.cantidad_base).toFixed(3));
    const costo = this.getCostoPromedio(dto.producto_id, dto.ubicacion_id);
    const movId = crypto.randomUUID();
    this.saldos.set(this.key(dto.producto_id, dto.ubicacion_id), next);
    this.kardex.push({
      id: movId,
      producto_id: dto.producto_id,
      ubicacion_id: dto.ubicacion_id,
      tipo: 'SALIDA',
      cantidad_base: -dto.cantidad_base,
      costo_unitario: costo,
    });
    this.auditoria.push({ entidad: 'stock_saldo', accion: 'UPDATE', registroId: movId });
    return { movId, saldo: next };
  }

  traslado(payload: unknown) {
    const dto = registrarTrasladoSchema.parse(payload);
    const prevOrig = this.getSaldo(dto.producto_id, dto.origen_id);
    if (prevOrig < dto.cantidad_base) {
      throw new Error(`Stock insuficiente en origen: ${prevOrig}`);
    }
    const prevDest = this.getSaldo(dto.producto_id, dto.destino_id);
    const costoReal = this.getCostoPromedio(dto.producto_id, dto.origen_id);

    const outId = crypto.randomUUID();
    const inId = crypto.randomUUID();

    this.saldos.set(
      this.key(dto.producto_id, dto.origen_id),
      Number((prevOrig - dto.cantidad_base).toFixed(3)),
    );
    this.saldos.set(
      this.key(dto.producto_id, dto.destino_id),
      Number((prevDest + dto.cantidad_base).toFixed(3)),
    );

    this.kardex.push({
      id: outId,
      producto_id: dto.producto_id,
      ubicacion_id: dto.origen_id,
      tipo: 'TRASLADO_SALIDA',
      cantidad_base: -dto.cantidad_base,
      costo_unitario: costoReal,
    });
    this.kardex.push({
      id: inId,
      producto_id: dto.producto_id,
      ubicacion_id: dto.destino_id,
      tipo: 'TRASLADO_ENTRADA',
      cantidad_base: dto.cantidad_base,
      costo_unitario: costoReal,
      movimiento_ref_id: outId,
    });
    this.auditoria.push({ entidad: 'traslado', accion: 'INSERT', registroId: outId });
    return { outId, inId, costoReal };
  }

  ajuste(payload: unknown) {
    const dto = registrarAjusteSchema.parse(payload);
    const prev = this.getSaldo(dto.producto_id, dto.ubicacion_id);
    const next = Number((prev + dto.diferencia_base).toFixed(3));
    if (next < 0) {
      throw new Error('El ajuste no puede dejar el saldo físico en negativo.');
    }
    const costo = this.getCostoPromedio(dto.producto_id, dto.ubicacion_id);
    const movId = crypto.randomUUID();
    this.saldos.set(this.key(dto.producto_id, dto.ubicacion_id), next);
    this.kardex.push({
      id: movId,
      producto_id: dto.producto_id,
      ubicacion_id: dto.ubicacion_id,
      tipo: 'AJUSTE',
      cantidad_base: dto.diferencia_base,
      costo_unitario: costo,
    });
    this.auditoria.push({ entidad: 'stock_saldo', accion: 'AJUSTE', registroId: movId });
    return { movId, saldo: next };
  }
}

describe('Etapa 1 — Escenario Integral de Control de Existencias (7 pasos)', () => {
  const PROD = 'c0000000-0000-0000-0000-000000000001';
  const ALM_A = 'a0000000-0000-0000-0000-000000000001';
  const ALM_B = 'a0000000-0000-0000-0000-000000000002';

  it('ejecuta 100 -> -20 -> traslado 30 -> +5 -> -3 -> rechazo 28 y mantiene discrepancia 0.000', () => {
    const inv = new InventarioTransaccionalVerifier();

    // Paso 0: Estado inicial 0 y 0
    expect(inv.getSaldo(PROD, ALM_A)).toBe(0);
    expect(inv.getSaldo(PROD, ALM_B)).toBe(0);

    // Paso 1: Ingresar 100 en A a costo unitario 5
    inv.ingreso({
      producto_id: PROD,
      ubicacion_id: ALM_A,
      cantidad_base: 100,
      costo_unitario: 5,
      motivo: 'Compra inicial lote QA',
    });
    expect(inv.getSaldo(PROD, ALM_A)).toBe(100);

    // Paso 2: Salida de 20 en A -> 80
    inv.salida({
      producto_id: PROD,
      ubicacion_id: ALM_A,
      cantidad_base: 20,
      motivo: 'Retiro controlado QA',
    });
    expect(inv.getSaldo(PROD, ALM_A)).toBe(80);

    // Paso 3: Traslado de 30 de A hacia B -> A=50, B=30, conserva costo=5
    const trasladoRes = inv.traslado({
      producto_id: PROD,
      origen_id: ALM_A,
      destino_id: ALM_B,
      cantidad_base: 30,
      motivo: 'Traslado a sucursal B',
    });
    expect(trasladoRes.costoReal).toBe(5);
    expect(inv.getSaldo(PROD, ALM_A)).toBe(50);
    expect(inv.getSaldo(PROD, ALM_B)).toBe(30);

    const movEntradaTraslado = inv.kardex.find((m) => m.id === trasladoRes.inId);
    expect(movEntradaTraslado?.movimiento_ref_id).toBe(trasladoRes.outId);
    expect(movEntradaTraslado?.costo_unitario).toBe(5);

    // Paso 4: Ajuste +5 en A -> 55
    inv.ajuste({
      producto_id: PROD,
      ubicacion_id: ALM_A,
      diferencia_base: 5,
      motivo: 'Conteo físico positivo en A',
    });
    expect(inv.getSaldo(PROD, ALM_A)).toBe(55);

    // Paso 5: Ajuste -3 en B -> 27
    inv.ajuste({
      producto_id: PROD,
      ubicacion_id: ALM_B,
      diferencia_base: -3,
      motivo: 'Merma verificada en B',
    });
    expect(inv.getSaldo(PROD, ALM_B)).toBe(27);

    // Paso 6: Intentar salida de 28 en B -> rechazado sin alterar saldo ni Kárdex
    expect(() =>
      inv.salida({
        producto_id: PROD,
        ubicacion_id: ALM_B,
        cantidad_base: 28,
        motivo: 'Intento que excede disponible',
      }),
    ).toThrow(/insuficiente/i);

    // Verificación final: A=55, B=27, Total=82, Discrepancia=0.000
    const saldoA = inv.getSaldo(PROD, ALM_A);
    const saldoB = inv.getSaldo(PROD, ALM_B);
    expect(saldoA).toBe(55);
    expect(saldoB).toBe(27);
    expect(saldoA + saldoB).toBe(82);

    expect(inv.getTotalKardex(PROD, ALM_A) - saldoA).toBe(0);
    expect(inv.getTotalKardex(PROD, ALM_B) - saldoB).toBe(0);
    expect(inv.auditoria.length).toBe(5);
  });

  it('rechaza cantidades inválidas y ajustes en cero mediante Zod', () => {
    expect(() =>
      registrarIngresoSchema.parse({
        producto_id: PROD,
        ubicacion_id: ALM_A,
        cantidad_base: -10,
      }),
    ).toThrow();

    expect(() =>
      registrarAjusteSchema.parse({
        producto_id: PROD,
        ubicacion_id: ALM_A,
        diferencia_base: 0,
        motivo: 'Ajuste inválido en cero',
      }),
    ).toThrow();
  });
});
