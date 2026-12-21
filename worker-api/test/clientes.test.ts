import { describe, it, expect } from 'vitest';
import { createApp } from '../src/index';
import { signAccessToken } from '../src/middleware/auth';
import {
  crearClienteSchema,
  actualizarClienteSchema,
  validarNumeroDocumento,
} from '../src/routes/clientes';
import { ROLES, type AuthUser, type EnvBindings } from '../src/types/env';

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

const baseEnv: EnvBindings = {
  JWT_SECRET: 'test_secret_agrocontrol_cloudflare_2026_32chars',
  NODE_ENV: 'test',
  CORS_ORIGINS: 'http://localhost:5173',
};

const VALID_LISTA_ID = 'b0000000-0000-0000-0000-000000000001';

describe('Validación de documentos de Clientes (RF-073)', () => {
  it('acepta DNI de exactamente 8 dígitos numéricos', () => {
    expect(validarNumeroDocumento('DNI', '12345678')).toBeNull();
  });

  it('rechaza DNI con longitud incorrecta o letras', () => {
    expect(validarNumeroDocumento('DNI', '1234567')).not.toBeNull();
    expect(validarNumeroDocumento('DNI', '123456789')).not.toBeNull();
    expect(validarNumeroDocumento('DNI', '1234567A')).not.toBeNull();
  });

  it('acepta RUC de exactamente 11 dígitos numéricos', () => {
    expect(validarNumeroDocumento('RUC', '20608945123')).toBeNull();
  });

  it('rechaza RUC con longitud incorrecta o letras', () => {
    expect(validarNumeroDocumento('RUC', '2060894512')).not.toBeNull();
    expect(validarNumeroDocumento('RUC', '206089451234')).not.toBeNull();
    expect(validarNumeroDocumento('RUC', '2060894512X')).not.toBeNull();
  });

  it('valida crearClienteSchema completo con RUC válido', () => {
    const parsed = crearClienteSchema.safeParse({
      tipo_documento: 'RUC',
      numero_documento: '20608945123',
      razon_social: 'Agrícola Valle Sur S.A.C.',
      email: 'compras@vallesur.pe',
      lista_precio_id: VALID_LISTA_ID,
    });
    expect(parsed.success).toBe(true);
  });

  it('rechaza crearClienteSchema si DNI tiene 7 dígitos o email inválido', () => {
    const parsed = crearClienteSchema.safeParse({
      tipo_documento: 'DNI',
      numero_documento: '1234567',
      razon_social: 'Juan Pérez',
      email: 'no-es-correo',
      lista_precio_id: VALID_LISTA_ID,
    });
    expect(parsed.success).toBe(false);
  });

  it('permite actualizar solo el estado activo en actualizarClienteSchema', () => {
    const parsed = actualizarClienteSchema.safeParse({ activo: false });
    expect(parsed.success).toBe(true);
  });
});

describe('Seguridad HTTP en /api/clientes', () => {
  it('rechaza GET /api/clientes sin token JWT con 401', async () => {
    const app = createApp();
    const res = await app.request('/api/clientes', {}, baseEnv);
    expect(res.status).toBe(401);
  });

  it('rechaza POST /api/clientes sin token JWT con 401', async () => {
    const app = createApp();
    const res = await app.request(
      '/api/clientes',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tipo_documento: 'DNI',
          numero_documento: '12345678',
          razon_social: 'Cliente Test',
          lista_precio_id: VALID_LISTA_ID,
        }),
      },
      baseEnv,
    );
    expect(res.status).toBe(401);
  });

  it('rechaza PUT /api/clientes/:id sin token JWT con 401', async () => {
    const app = createApp();
    const res = await app.request(
      '/api/clientes/a0000000-0000-0000-0000-000000000099',
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ activo: false }),
      },
      baseEnv,
    );
    expect(res.status).toBe(401);
  });

  it('rechaza GET /api/clientes/:id con UUID inválido devolviendo 400 (no 500)', async () => {
    const app = createApp();
    const user: AuthUser = {
      id: 'e0000000-0000-0000-0000-000000000001',
      username: 'alipio.admin',
      nombre_completo: 'Sr. Alipio',
      rol: ROLES.ADMINISTRADOR_PROPIETARIO,
      token_version: 1,
    };
    const envWithKv: EnvBindings = { ...baseEnv, AGRO_KV: createMockKv(user) };
    const token = await signAccessToken(user, envWithKv);

    const res = await app.request(
      '/api/clientes/no-es-un-uuid',
      { headers: { Authorization: `Bearer ${token}` } },
      envWithKv,
    );

    expect(res.status).toBe(400);
    const body = (await res.json()) as { code: string };
    expect(body.code).toBe('INVALID_UUID');
  });

  it('impide que OPERADOR_ALMACEN cree un cliente (403 Forbidden)', async () => {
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
      '/api/clientes',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          tipo_documento: 'DNI',
          numero_documento: '12345678',
          razon_social: 'Cliente Bloqueado',
          lista_precio_id: VALID_LISTA_ID,
        }),
      },
      envWithKv,
    );

    expect(res.status).toBe(403);
  });

  it('impide que VENDEDOR edite un cliente (403 Forbidden)', async () => {
    const app = createApp();
    const vendedor: AuthUser = {
      id: 'e0000000-0000-0000-0000-000000000004',
      username: 'vendedor1',
      nombre_completo: 'Vendedor Ruta',
      rol: ROLES.VENDEDOR,
      token_version: 1,
    };
    const envWithKv: EnvBindings = { ...baseEnv, AGRO_KV: createMockKv(vendedor) };
    const token = await signAccessToken(vendedor, envWithKv);

    const res = await app.request(
      '/api/clientes/a0000000-0000-0000-0000-000000000099',
      {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ activo: false }),
      },
      envWithKv,
    );

    expect(res.status).toBe(403);
  });
});
