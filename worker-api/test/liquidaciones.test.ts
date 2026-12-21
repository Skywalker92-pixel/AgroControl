import { describe, it, expect } from 'vitest';
import { createApp } from '../src/index';
import { signAccessToken } from '../src/middleware/auth';
import {
  calcularPlanLiquidacionItem,
  crearLiquidacionSchema,
} from '../src/routes/liquidaciones';
import { ROLES, type AuthUser, type EnvBindings } from '../src/types/env';

const baseEnv: EnvBindings = {
  JWT_SECRET: 'test_secret_agrocontrol_cloudflare_2026_32chars',
  NODE_ENV: 'test',
  CORS_ORIGINS: 'http://localhost:5173',
};

function createMockKv(user: AuthUser): KVNamespace {
  const store = new Map<string, string>();
  store.set(
    `user_tv:${user.id}`,
    JSON.stringify({ activo: true, tv: user.token_version, user }),
  );
  return {
    get: async (key: string, type?: string) => {
      const val = store.get(key) ?? null;
      if (val && type === 'json') return JSON.parse(val);
      return val;
    },
    put: async (key: string, val: string) => {
      store.set(key, val);
    },
  } as unknown as KVNamespace;
}

/**
 * Simula el saldo físico paso a paso de la bodega móvil verificando que:
 * 1) Jamás caiga en negativo intermedio (cumple chk_stock_fisica_no_negativo).
 * 2) Al finalizar la liquidación, el saldo en bodega móvil quede exactamente en 0.
 */
function simularSaldoBodegaMovil(params: {
  cantidadCargada: number;
  cantidadVendidaReportada: number;
  cantidadRetornada: number;
  yaVendidoSync: number;
}) {
  const plan = calcularPlanLiquidacionItem(params);
  let saldo = Number((params.cantidadCargada - params.yaVendidoSync).toFixed(3));
  let minimoIntermedio = saldo;

  // Paso A: Sobrante primero
  saldo = Number((saldo + plan.ajusteSobrantePrevio).toFixed(3));
  minimoIntermedio = Math.min(minimoIntermedio, saldo);

  // Paso B: Venta neta pendiente (no doble descuento)
  saldo = Number((saldo - plan.ventaNetaADescontar).toFixed(3));
  minimoIntermedio = Math.min(minimoIntermedio, saldo);

  // Paso C: Retorno
  saldo = Number((saldo - params.cantidadRetornada).toFixed(3));
  minimoIntermedio = Math.min(minimoIntermedio, saldo);

  // Paso D: Faltante
  saldo = Number((saldo - plan.ajusteFaltante).toFixed(3));
  minimoIntermedio = Math.min(minimoIntermedio, saldo);

  return { plan, saldoFinal: saldo, minimoIntermedio };
}

describe('Invariante matemática de Liquidaciones (cero doble descuento y sobrantes)', () => {
  it('cuadra a 0 sin ventas previas sincronizadas', () => {
    const res = simularSaldoBodegaMovil({
      cantidadCargada: 100,
      cantidadVendidaReportada: 70,
      cantidadRetornada: 30,
      yaVendidoSync: 0,
    });
    expect(res.plan.diferencia).toBe(0);
    expect(res.plan.ventaNetaADescontar).toBe(70);
    expect(res.minimoIntermedio).toBeGreaterThanOrEqual(0);
    expect(res.saldoFinal).toBe(0);
  });

  it('evita el doble descuento cuando el 100% de ventas ya llegó por Sync Móvil', () => {
    const res = simularSaldoBodegaMovil({
      cantidadCargada: 100,
      cantidadVendidaReportada: 65,
      cantidadRetornada: 35,
      yaVendidoSync: 65,
    });
    expect(res.plan.ventaNetaADescontar).toBe(0);
    expect(res.minimoIntermedio).toBeGreaterThanOrEqual(0);
    expect(res.saldoFinal).toBe(0);
  });

  it('descuenta solo el saldo neto cuando hubo Sync Móvil parcial + venta manual en liquidación', () => {
    const res = simularSaldoBodegaMovil({
      cantidadCargada: 50,
      cantidadVendidaReportada: 35,
      cantidadRetornada: 15,
      yaVendidoSync: 20,
    });
    expect(res.plan.ventaNetaADescontar).toBe(15);
    expect(res.minimoIntermedio).toBeGreaterThanOrEqual(0);
    expect(res.saldoFinal).toBe(0);
  });

  it('maneja SOBRANTE (diferencia < 0) sin caer jamás en saldo negativo intermedio', () => {
    const res = simularSaldoBodegaMovil({
      cantidadCargada: 10,
      cantidadVendidaReportada: 6,
      cantidadRetornada: 5,
      yaVendidoSync: 4,
    });
    expect(res.plan.diferencia).toBe(-1);
    expect(res.plan.ajusteSobrantePrevio).toBe(1);
    expect(res.plan.ventaNetaADescontar).toBe(2);
    expect(res.minimoIntermedio).toBeGreaterThanOrEqual(0);
    expect(res.saldoFinal).toBe(0);
  });

  it('maneja FALTANTE (diferencia > 0) dejando bodega móvil exactamente en 0', () => {
    const res = simularSaldoBodegaMovil({
      cantidadCargada: 20,
      cantidadVendidaReportada: 12,
      cantidadRetornada: 6,
      yaVendidoSync: 10,
    });
    expect(res.plan.diferencia).toBe(2);
    expect(res.plan.ajusteFaltante).toBe(2);
    expect(res.minimoIntermedio).toBeGreaterThanOrEqual(0);
    expect(res.saldoFinal).toBe(0);
  });

  it('valida crearLiquidacionSchema con UUIDs del seed', () => {
    const ok = crearLiquidacionSchema.safeParse({
      carga_distribucion_id: 'a0000000-0000-0000-0000-000000000010',
      total_cobrado: 1250.5,
      items: [
        {
          producto_id: 'c0000000-0000-0000-0000-000000000001',
          cantidad_vendida: 10,
          cantidad_retornada: 5,
          precio_unitario_promedio: 125.05,
        },
      ],
    });
    expect(ok.success).toBe(true);
  });
});

describe('Seguridad HTTP en /api/distribucion/liquidaciones', () => {
  it('impide que un VENDEDOR liquide una carga (403 Forbidden)', async () => {
    const app = createApp();
    const vendedor: AuthUser = {
      id: 'e0000000-0000-0000-0000-000000000004',
      username: 'vendedor1',
      nombre_completo: 'Vendedor 1',
      rol: ROLES.VENDEDOR,
      token_version: 1,
    };
    const envWithKv: EnvBindings = { ...baseEnv, AGRO_KV: createMockKv(vendedor) };
    const token = await signAccessToken(vendedor, envWithKv);

    const res = await app.request(
      '/api/distribucion/liquidaciones',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          carga_distribucion_id: 'a0000000-0000-0000-0000-000000000010',
          total_cobrado: 500,
          items: [
            {
              producto_id: 'c0000000-0000-0000-0000-000000000001',
              cantidad_vendida: 5,
              cantidad_retornada: 0,
            },
          ],
        }),
      },
      envWithKv,
    );
    expect(res.status).toBe(403);
  });

  it('rechaza UUID inválido en GET /api/distribucion/liquidaciones/preparar/:cargaId con 400', async () => {
    const app = createApp();
    const admin: AuthUser = {
      id: 'e0000000-0000-0000-0000-000000000001',
      username: 'alipio.admin',
      nombre_completo: 'Sr. Alipio',
      rol: ROLES.ADMINISTRADOR_PROPIETARIO,
      token_version: 1,
    };
    const envWithKv: EnvBindings = { ...baseEnv, AGRO_KV: createMockKv(admin) };
    const token = await signAccessToken(admin, envWithKv);

    const res = await app.request(
      '/api/distribucion/liquidaciones/preparar/id-malo',
      { headers: { Authorization: `Bearer ${token}` } },
      envWithKv,
    );
    expect(res.status).toBe(400);
  });
});
