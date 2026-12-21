import { describe, it, expect } from 'vitest';
import { Hono } from 'hono';
import { createApp } from '../src/index';
import {
  authMiddleware,
  cacheUserSession,
  invalidateUserSessionCache,
  requireRoles,
  signAccessToken,
  userSessionCacheKey,
} from '../src/middleware/auth';
import { errorHandler } from '../src/middleware/error-handler';
import { extractClientIp } from '../src/middleware/logger';
import { parseUuidParam } from '../src/middleware/validate';
import { ROLES, type AppContext, type AuthUser, type EnvBindings } from '../src/types/env';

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

function buildProtectedTestApp() {
  const app = new Hono<AppContext>();
  app.onError(errorHandler);

  app.get('/api/privado', authMiddleware, (c) => {
    return c.json({ ok: true, user: c.get('user') });
  });

  app.post(
    '/api/solo-propietario',
    authMiddleware,
    requireRoles(ROLES.ADMINISTRADOR_PROPIETARIO),
    (c) => c.json({ ok: true, rol: c.get('user')?.rol }),
  );

  return app;
}

const sampleAdminSecundario: AuthUser = {
  id: '11111111-1111-4111-8111-111111111111',
  username: 'admin.secundario',
  nombre_completo: 'Admin Secundario Prueba',
  rol: ROLES.ADMINISTRADOR_SECUNDARIO,
  token_version: 2,
};

const samplePropietario: AuthUser = {
  id: '22222222-2222-4222-8222-222222222222',
  username: 'alipio.admin',
  nombre_completo: 'Sr. Alipio Propietario',
  rol: ROLES.ADMINISTRADOR_PROPIETARIO,
  token_version: 1,
};

describe('Bloque A — Seguridad Base, JWT + KV Revocation, RBAC y CORS', () => {
  it('autentica un JWT válido contra sesión activa en AGRO_KV', async () => {
    const { kv } = createMockKv();
    const env: EnvBindings = {
      JWT_SECRET: 'test_secret_agrocontrol_cloudflare_2026_32chars',
      NODE_ENV: 'test',
      AGRO_KV: kv,
    };

    await cacheUserSession(env, sampleAdminSecundario, true);
    const token = await signAccessToken(sampleAdminSecundario, env);

    const app = buildProtectedTestApp();
    const res = await app.request(
      '/api/privado',
      { headers: { Authorization: `Bearer ${token}` } },
      env,
    );

    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; user: AuthUser };
    expect(body.ok).toBe(true);
    expect(body.user.id).toBe(sampleAdminSecundario.id);
    expect(body.user.rol).toBe(ROLES.ADMINISTRADOR_SECUNDARIO);
  });

  it('revoca de inmediato un JWT cuando token_version sube o el usuario pasa a inactivo en AGRO_KV', async () => {
    const { kv } = createMockKv();
    const env: EnvBindings = {
      JWT_SECRET: 'test_secret_agrocontrol_cloudflare_2026_32chars',
      NODE_ENV: 'test',
      AGRO_KV: kv,
    };

    // Token emitido con token_version = 2
    const oldToken = await signAccessToken(sampleAdminSecundario, env);

    // Se incrementa token_version a 3 (ej. cambio o reseteo de contraseña)
    await cacheUserSession(env, { ...sampleAdminSecundario, token_version: 3 }, true);

    const app = buildProtectedTestApp();
    const resRevoked = await app.request(
      '/api/privado',
      { headers: { Authorization: `Bearer ${oldToken}` } },
      env,
    );

    expect(resRevoked.status).toBe(401);
    const bodyRevoked = (await resRevoked.json()) as { code: string };
    expect(bodyRevoked.code).toBe('TOKEN_REVOKED');

    // Mismo token_version pero usuario desactivado (activo = false)
    await cacheUserSession(env, sampleAdminSecundario, false);
    const resInactive = await app.request(
      '/api/privado',
      { headers: { Authorization: `Bearer ${oldToken}` } },
      env,
    );

    expect(resInactive.status).toBe(401);
    const bodyInactive = (await resInactive.json()) as { code: string };
    expect(bodyInactive.code).toBe('TOKEN_REVOKED');
  });

  it('invalidateUserSessionCache elimina de inmediato la clave user_tv:<id> en AGRO_KV', async () => {
    const { kv, store } = createMockKv();
    const env: EnvBindings = {
      JWT_SECRET: 'test_secret_agrocontrol_cloudflare_2026_32chars',
      NODE_ENV: 'test',
      AGRO_KV: kv,
    };

    await cacheUserSession(env, sampleAdminSecundario, true);
    const key = userSessionCacheKey(sampleAdminSecundario.id);
    expect(store.has(key)).toBe(true);

    await invalidateUserSessionCache(env, sampleAdminSecundario.id);
    expect(store.has(key)).toBe(false);
  });

  it('rechaza secretos JWT débiles o de demostración cuando NODE_ENV=production', async () => {
    const weakEnv: EnvBindings = {
      JWT_SECRET: 'agrocontrol_secret_pass_demo_123456',
      NODE_ENV: 'production',
    };

    await expect(signAccessToken(samplePropietario, weakEnv)).rejects.toMatchObject({
      statusCode: 500,
      code: 'JWT_WEAK_SECRET',
    });
  });

  it('aplica RBAC estricto con requireRoles (403 a rol no autorizado y 200 a rol permitido)', async () => {
    const { kv } = createMockKv();
    const env: EnvBindings = {
      JWT_SECRET: 'test_secret_agrocontrol_cloudflare_2026_32chars',
      NODE_ENV: 'test',
      AGRO_KV: kv,
    };

    await cacheUserSession(env, sampleAdminSecundario, true);
    await cacheUserSession(env, samplePropietario, true);

    const tokenSecundario = await signAccessToken(sampleAdminSecundario, env);
    const tokenPropietario = await signAccessToken(samplePropietario, env);

    const app = buildProtectedTestApp();

    const resForbidden = await app.request(
      '/api/solo-propietario',
      { method: 'POST', headers: { Authorization: `Bearer ${tokenSecundario}` } },
      env,
    );
    expect(resForbidden.status).toBe(403);
    const bodyForbidden = (await resForbidden.json()) as { code: string };
    expect(bodyForbidden.code).toBe('FORBIDDEN');

    const resAllowed = await app.request(
      '/api/solo-propietario',
      { method: 'POST', headers: { Authorization: `Bearer ${tokenPropietario}` } },
      env,
    );
    expect(resAllowed.status).toBe(200);
  });

  it('permite orígenes CORS autorizados exponiendo X-Request-Id y omite cabecera en orígenes no autorizados o vacíos', async () => {
    const env: EnvBindings = {
      JWT_SECRET: 'test_secret_agrocontrol_cloudflare_2026_32chars',
      NODE_ENV: 'production',
      CORS_ORIGINS: 'https://agrocontrol.pages.dev',
    };

    const app = createApp();

    const resAllowed = await app.request(
      '/api/health',
      { headers: { Origin: 'https://agrocontrol.pages.dev' } },
      env,
    );
    expect(resAllowed.headers.get('access-control-allow-origin')).toBe(
      'https://agrocontrol.pages.dev',
    );
    expect(resAllowed.headers.get('access-control-expose-headers')).toContain('X-Request-Id');

    const resDenied = await app.request(
      '/api/health',
      { headers: { Origin: 'https://atacante.example' } },
      env,
    );
    expect(resDenied.headers.get('access-control-allow-origin')).toBeNull();

    const resNoOrigin = await app.request('/api/health', {}, env);
    expect(resNoOrigin.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('prioriza CF-Connecting-IP frente a X-Forwarded-For para evitar spoofing de IP', () => {
    const headers = new Headers({
      'CF-Connecting-IP': '190.236.45.12',
      'X-Forwarded-For': '10.0.0.1, 1.2.3.4',
    });
    expect(extractClientIp(headers)).toBe('190.236.45.12');
  });

  it('acepta UUIDs hexadecimales de PostgreSQL (incluidos los UUIDs sintéticos de los seeds) y rechaza valores inválidos', () => {
    expect(parseUuidParam('e0000000-0000-0000-0000-000000000001')).toBe(
      'e0000000-0000-0000-0000-000000000001',
    );
    expect(() => parseUuidParam('no-es-un-uuid')).toThrow();
  });
});
