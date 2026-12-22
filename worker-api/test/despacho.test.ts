import { describe, it, expect } from 'vitest';
import { createApp } from '../src/index';
import { signAccessToken } from '../src/middleware/auth';
import {
  anularDespachadaSchema,
  crearProformaSchema,
  validarPermisoRolDespacho,
  validarPropiedadProforma,
  validarTransicionEstado,
} from '../src/routes/despacho';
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

describe('Reglas de dominio y seguridad de Despacho (RF-061..072)', () => {
  it('permite transiciones válidas de la máquina de estados', () => {
    expect(() => validarTransicionEstado('BORRADOR', 'RESERVADO')).not.toThrow();
    expect(() => validarTransicionEstado('RESERVADO', 'PREPARADO')).not.toThrow();
    expect(() => validarTransicionEstado('PREPARADO', 'DESPACHADO')).not.toThrow();
    expect(() => validarTransicionEstado('RESERVADO', 'ANULADO')).not.toThrow();
  });

  it('bloquea transiciones inválidas (ej. BORRADOR -> DESPACHADO o ANULADO -> RESERVADO)', () => {
    expect(() => validarTransicionEstado('BORRADOR', 'DESPACHADO')).toThrow();
    expect(() => validarTransicionEstado('DESPACHADO', 'ANULADO')).toThrow();
    expect(() => validarTransicionEstado('ANULADO', 'RESERVADO')).toThrow();
  });

  it('impide que un VENDEDOR pase una proforma a PREPARADO o DESPACHADO', () => {
    expect(() => validarPermisoRolDespacho('PREPARADO', ROLES.VENDEDOR)).toThrow();
    expect(() => validarPermisoRolDespacho('DESPACHADO', ROLES.VENDEDOR)).toThrow();
    expect(() => validarPermisoRolDespacho('DESPACHADO', ROLES.OPERADOR_ALMACEN)).not.toThrow();
  });

  it('bloquea IDOR cuando un VENDEDOR intenta acceder a una proforma ajena', () => {
    const vendedor: AuthUser = {
      id: 'e0000000-0000-0000-0000-000000000004',
      username: 'vendedor1',
      nombre_completo: 'Vendedor 1',
      rol: ROLES.VENDEDOR,
      token_version: 1,
    };
    const otroUsuarioId = 'e0000000-0000-0000-0000-000000000099';

    expect(() => validarPropiedadProforma(otroUsuarioId, vendedor)).toThrow();
    expect(() => validarPropiedadProforma(vendedor.id, vendedor)).not.toThrow();
  });

  it('valida crearProformaSchema con UUIDs del seed y rechaza items vacío', () => {
    const ok = crearProformaSchema.safeParse({
      cliente_id: 'a0000000-0000-0000-0000-000000000010',
      ubicacion_id: 'a0000000-0000-0000-0000-000000000001',
      items: [{ producto_id: 'c0000000-0000-0000-0000-000000000001', unidades_sueltas: 5 }],
    });
    expect(ok.success).toBe(true);

    const vacio = crearProformaSchema.safeParse({
      cliente_id: 'a0000000-0000-0000-0000-000000000010',
      ubicacion_id: 'a0000000-0000-0000-0000-000000000001',
      items: [],
    });
    expect(vacio.success).toBe(false);
  });

  it('exige motivo de al menos 10 caracteres en anulación formal de despachada', () => {
    expect(anularDespachadaSchema.safeParse({ motivo: 'error' }).success).toBe(false);
    expect(
      anularDespachadaSchema.safeParse({ motivo: 'Cliente devolvió la mercadería dañada en transporte' })
        .success,
    ).toBe(true);
  });
});

describe('Seguridad HTTP en /api/despacho/proformas', () => {
  it('rechaza GET /api/despacho/proformas sin token con 401', async () => {
    const app = createApp();
    const res = await app.request('/api/despacho/proformas', {}, baseEnv);
    expect(res.status).toBe(401);
  });

  it('rechaza UUID inválido en GET /api/despacho/proformas/:id con 400', async () => {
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
      '/api/despacho/proformas/id-invalido',
      { headers: { Authorization: `Bearer ${token}` } },
      envWithKv,
    );
    expect(res.status).toBe(400);
  });

  it('impide que OPERADOR_ALMACEN ejecute anulación formal de proforma despachada (403)', async () => {
    const app = createApp();
    const operador: AuthUser = {
      id: 'e0000000-0000-0000-0000-000000000003',
      username: 'almacen1',
      nombre_completo: 'Operador Almacén',
      rol: ROLES.OPERADOR_ALMACEN,
      token_version: 1,
    };
    const envWithKv: EnvBindings = { ...baseEnv, AGRO_KV: createMockKv(operador) };
    const token = await signAccessToken(operador, envWithKv);

    const res = await app.request(
      '/api/despacho/proformas/a0000000-0000-0000-0000-000000000099/anular-despachada',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ motivo: 'Anulación no autorizada por operador' }),
      },
      envWithKv,
    );
    expect(res.status).toBe(403);
  });
});
