import { describe, it, expect } from 'vitest';
import { createApp } from '../src/index';
import { signAccessToken } from '../src/middleware/auth';
import { crearVehiculoSchema } from '../src/routes/vehiculos';
import { crearCargaSchema, validarPropiedadCarga } from '../src/routes/cargas';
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

describe('Validaciones de Vehículos y Cargas de Distribución (RF-078..083)', () => {
  it('normaliza placa a mayúsculas y rechaza placas con formato inválido', () => {
    const ok = crearVehiculoSchema.safeParse({ placa: ' abc-123 ', marca: 'Toyota' });
    expect(ok.success).toBe(true);
    if (ok.success) expect(ok.data.placa).toBe('ABC-123');

    const bad = crearVehiculoSchema.safeParse({ placa: 'A1!' });
    expect(bad.success).toBe(false);
  });

  it('valida crearCargaSchema con UUIDs del seed y rechaza detalles vacíos', () => {
    const ok = crearCargaSchema.safeParse({
      almacen_origen_id: 'a0000000-0000-0000-0000-000000000001',
      vehiculo_id: 'a0000000-0000-0000-0000-000000000050',
      trabajador_id: 'e0000000-0000-0000-0000-000000000004',
      detalles: [
        { producto_id: 'c0000000-0000-0000-0000-000000000001', cantidad_unidades_sueltas: 10 },
      ],
    });
    expect(ok.success).toBe(true);

    const vacio = crearCargaSchema.safeParse({
      almacen_origen_id: 'a0000000-0000-0000-0000-000000000001',
      vehiculo_id: 'a0000000-0000-0000-0000-000000000050',
      trabajador_id: 'e0000000-0000-0000-0000-000000000004',
      detalles: [],
    });
    expect(vacio.success).toBe(false);
  });

  it('bloquea IDOR cuando un VENDEDOR intenta ver una carga de otro vendedor', () => {
    const vendedor: AuthUser = {
      id: 'e0000000-0000-0000-0000-000000000004',
      username: 'vendedor1',
      nombre_completo: 'Vendedor 1',
      rol: ROLES.VENDEDOR,
      token_version: 1,
    };
    expect(() => validarPropiedadCarga('e0000000-0000-0000-0000-000000000099', vendedor)).toThrow();
    expect(() => validarPropiedadCarga(vendedor.id, vendedor)).not.toThrow();
  });
});

describe('Seguridad HTTP en /api/distribucion/*', () => {
  it('impide que un VENDEDOR cree un vehículo (403 Forbidden)', async () => {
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
      '/api/distribucion/vehiculos',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ placa: 'XYZ-999' }),
      },
      envWithKv,
    );
    expect(res.status).toBe(403);
  });

  it('impide que un VENDEDOR despache una carga (403 Forbidden)', async () => {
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
      '/api/distribucion/cargas/a0000000-0000-0000-0000-000000000099/despachar',
      {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}` },
      },
      envWithKv,
    );
    expect(res.status).toBe(403);
  });

  it('rechaza UUID inválido en GET /api/distribucion/vehiculos/:id con 400', async () => {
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
      '/api/distribucion/vehiculos/no-es-uuid',
      { headers: { Authorization: `Bearer ${token}` } },
      envWithKv,
    );
    expect(res.status).toBe(400);
  });
});
