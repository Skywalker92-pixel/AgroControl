import { describe, it, expect, beforeEach } from 'vitest';
import * as bcrypt from 'bcryptjs';
import { createApp } from '../src/index';
import { userSessionCacheKey } from '../src/middleware/auth';
import {
  ANONYMOUS_AUDIT_UUID,
  cambiarPasswordPropioSchema,
  passwordStrengthSchema,
  resetLocalLoginRateLimiter,
  type AuthStore,
  type AuthUserRecord,
} from '../src/routes/auth';
import { ROLES, type EnvBindings } from '../src/types/env';

function createMockKv() {
  const store = new Map<string, string>();
  const kv = {
    async get<T = string>(key: string, type?: string): Promise<T | string | null> {
      const val = store.get(key);
      if (val === undefined) return null;
      if (type === 'json') return JSON.parse(val) as T;
      return val;
    },
    async put(key: string, value: string): Promise<void> {
      store.set(key, value);
    },
    async delete(key: string): Promise<void> {
      store.delete(key);
    },
  } as unknown as KVNamespace;

  return { kv, store };
}

const seedHash = bcrypt.hashSync('AgroControl2026*', 10);

function createMockAuthStore() {
  const users = new Map<string, AuthUserRecord>([
    [
      'e0000000-0000-0000-0000-000000000001',
      {
        id: 'e0000000-0000-0000-0000-000000000001',
        username: 'alipio.admin',
        passwordHash: seedHash,
        nombreCompleto: 'Sr. Alipio Propietario',
        email: 'alipio@agrocontrol.pe',
        rol: ROLES.ADMINISTRADOR_PROPIETARIO,
        tokenVersion: 1,
        activo: true,
      },
    ],
    [
      'e0000000-0000-0000-0000-000000000099',
      {
        id: 'e0000000-0000-0000-0000-000000000099',
        username: 'vendedor.inactivo',
        passwordHash: seedHash,
        nombreCompleto: 'Vendedor Deshabilitado',
        email: null,
        rol: ROLES.VENDEDOR,
        tokenVersion: 1,
        activo: false,
      },
    ],
  ]);

  const audits: Array<{
    entidad: string;
    registroId: string;
    accion: string;
    ipOrigen?: string | null;
    valorNuevo?: unknown;
  }> = [];

  const authStore: AuthStore = {
    async findByUsername(_env, username) {
      for (const u of users.values()) {
        if (u.username === username) return { ...u };
      }
      return null;
    },
    async findById(_env, id) {
      const u = users.get(id);
      return u ? { ...u } : null;
    },
    async recordLoginAudit(_env, audit) {
      audits.push({
        entidad: audit.entidad,
        registroId: audit.registroId ?? ANONYMOUS_AUDIT_UUID,
        accion: audit.accion,
        ipOrigen: audit.ipOrigen,
        valorNuevo: audit.valorNuevo,
      });
    },
    async updateOwnPassword(_env, { userId, newPasswordHash, ipOrigen }) {
      const u = users.get(userId)!;
      u.passwordHash = newPasswordHash;
      u.tokenVersion += 1;
      audits.push({
        entidad: 'usuario',
        registroId: userId,
        accion: 'CAMBIO_PASSWORD',
        ipOrigen,
        valorNuevo: { token_version: u.tokenVersion },
      });
      return { tokenVersion: u.tokenVersion };
    },
  };

  return { users, audits, authStore };
}

describe('Módulo /api/auth — Validaciones Zod, Anti-enumeración, JWT y Revocación KV', () => {
  let env: EnvBindings;
  let kvStore: Map<string, string>;
  let mock: ReturnType<typeof createMockAuthStore>;
  let app: ReturnType<typeof createApp>;

  beforeEach(() => {
    resetLocalLoginRateLimiter();
    const { kv, store } = createMockKv();
    kvStore = store;
    env = {
      JWT_SECRET: 'test_secret_agrocontrol_cloudflare_2026_32chars',
      NODE_ENV: 'test',
      CORS_ORIGINS: 'http://localhost:5173',
      LOGIN_RATE_LIMIT_MAX: '20',
      AGRO_KV: kv,
    };
    mock = createMockAuthStore();
    app = createApp({ authStore: mock.authStore });
  });

  it('valida longitud estricta de contraseñas (8 a 72 caracteres)', () => {
    expect(passwordStrengthSchema.safeParse('1234567').success).toBe(false);
    expect(passwordStrengthSchema.safeParse('a'.repeat(73)).success).toBe(false);
    expect(passwordStrengthSchema.safeParse('ClaveValida2026*').success).toBe(true);
    expect(
      cambiarPasswordPropioSchema.safeParse({
        password_actual: 'MismaClave123*',
        password_nueva: 'MismaClave123*',
      }).success,
    ).toBe(false);
  });

  it('rechaza GET /api/auth/perfil y PATCH /api/auth/cambiar-password sin token con 401', async () => {
    const resPerfil = await app.request('/api/auth/perfil', {}, env);
    expect(resPerfil.status).toBe(401);

    const resCambio = await app.request(
      '/api/auth/cambiar-password',
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          password_actual: 'AgroControl2026*',
          password_nueva: 'NuevaClaveSegura123*',
        }),
      },
      env,
    );
    expect(resCambio.status).toBe(401);
  });

  it('inicia sesión exitosamente, audita clientIp, entrega perfil y no expone /api/auth/admin-only', async () => {
    const loginRes = await app.request(
      '/api/auth/login',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '190.236.10.20',
        },
        body: JSON.stringify({
          username: 'alipio.admin',
          password: 'AgroControl2026*',
        }),
      },
      env,
    );

    expect(loginRes.status).toBe(200);
    const body = (await loginRes.json()) as {
      access_token: string;
      usuario: { id: string; username: string; rol: string };
    };
    expect(body.access_token).toBeTruthy();
    expect(body.usuario.username).toBe('alipio.admin');
    expect(mock.audits[0].ipOrigen).toBe('190.236.10.20');

    const perfilRes = await app.request(
      '/api/auth/perfil',
      { headers: { Authorization: `Bearer ${body.access_token}` } },
      env,
    );
    expect(perfilRes.status).toBe(200);

    const adminOnlyRes = await app.request(
      '/api/auth/admin-only',
      { headers: { Authorization: `Bearer ${body.access_token}` } },
      env,
    );
    expect(adminOnlyRes.status).toBe(404);
  });

  it('devuelve SIEMPRE el mensaje genérico "Credenciales inválidas." para usuario inexistente o inactivo (anti-enumeración)', async () => {
    const resUnknown = await app.request(
      '/api/auth/login',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'no.existe', password: 'AgroControl2026*' }),
      },
      env,
    );
    expect(resUnknown.status).toBe(401);
    const bodyUnknown = (await resUnknown.json()) as { message: string };
    expect(bodyUnknown.message).toBe('Credenciales inválidas.');

    const resInactive = await app.request(
      '/api/auth/login',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'vendedor.inactivo', password: 'AgroControl2026*' }),
      },
      env,
    );
    expect(resInactive.status).toBe(401);
    const bodyInactive = (await resInactive.json()) as { message: string };
    expect(bodyInactive.message).toBe('Credenciales inválidas.');
  });

  it('cambia contraseña propia exigiendo 8..72 chars, incrementa token_version, borra user_tv:<id> en AGRO_KV y audita CAMBIO_PASSWORD', async () => {
    const loginRes = await app.request(
      '/api/auth/login',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'alipio.admin', password: 'AgroControl2026*' }),
      },
      env,
    );
    const { access_token, usuario } = (await loginRes.json()) as {
      access_token: string;
      usuario: { id: string };
    };
    const kvKey = userSessionCacheKey(usuario.id);
    expect(kvStore.has(kvKey)).toBe(true);

    // Contraseña < 8 caracteres -> 400
    const shortRes = await app.request(
      '/api/auth/cambiar-password',
      {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ password_actual: 'AgroControl2026*', password_nueva: 'Corta1*' }),
      },
      env,
    );
    expect(shortRes.status).toBe(400);

    // Contraseña > 72 caracteres -> 400
    const longRes = await app.request(
      '/api/auth/cambiar-password',
      {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          password_actual: 'AgroControl2026*',
          password_nueva: 'X'.repeat(73),
        }),
      },
      env,
    );
    expect(longRes.status).toBe(400);

    // Cambio válido
    const okRes = await app.request(
      '/api/auth/cambiar-password',
      {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          password_actual: 'AgroControl2026*',
          password_nueva: 'NuevaClaveFuerte2026!',
        }),
      },
      env,
    );
    expect(okRes.status).toBe(200);

    // Verifica que user_tv:<userId> fue borrado de AGRO_KV y token_version subió a 2
    expect(kvStore.has(kvKey)).toBe(false);
    expect(mock.users.get(usuario.id)?.tokenVersion).toBe(2);
    expect(mock.audits.some((a) => a.accion === 'CAMBIO_PASSWORD')).toBe(true);
  });
});
