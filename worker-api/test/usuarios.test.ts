import { describe, it, expect, beforeEach } from 'vitest';
import * as bcrypt from 'bcryptjs';
import { createApp } from '../src/index';
import {
  cacheUserSession,
  signAccessToken,
  userSessionCacheKey,
} from '../src/middleware/auth';
import type {
  UsuarioPublicRecord,
  UsuariosStore,
} from '../src/routes/usuarios';
import { ROLES, type AuthUser, type EnvBindings } from '../src/types/env';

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

const OWNER_ID = 'b0000000-0000-0000-0000-000000000001';
const SEC_ADMIN_ID = 'b0000000-0000-0000-0000-000000000002';
const VENDEDOR_ID = 'b0000000-0000-0000-0000-000000000004';

const ownerAuth: AuthUser = {
  id: OWNER_ID,
  username: 'alipio.admin',
  nombre_completo: 'Sr. Alipio Propietario',
  rol: ROLES.ADMINISTRADOR_PROPIETARIO,
  token_version: 1,
};

const secAdminAuth: AuthUser = {
  id: SEC_ADMIN_ID,
  username: 'esposa.admin',
  nombre_completo: 'Admin Secundario',
  rol: ROLES.ADMINISTRADOR_SECUNDARIO,
  token_version: 1,
};

const vendedorAuth: AuthUser = {
  id: VENDEDOR_ID,
  username: 'vendedor1',
  nombre_completo: 'Fernando Vendedor',
  rol: ROLES.VENDEDOR,
  token_version: 1,
};

function createMockUsuariosStore() {
  const now = new Date('2026-12-21T10:00:00.000Z');
  const initialHash = bcrypt.hashSync('AgroControl2026*', 10);

  const users = new Map<string, UsuarioPublicRecord & { passwordHash: string }>([
    [
      OWNER_ID,
      {
        id: OWNER_ID,
        username: ownerAuth.username,
        passwordHash: initialHash,
        nombreCompleto: ownerAuth.nombre_completo,
        email: 'alipio@agrocontrol.pe',
        rol: ownerAuth.rol,
        tokenVersion: 1,
        activo: true,
        creadoEn: now,
        actualizadoEn: now,
      },
    ],
    [
      SEC_ADMIN_ID,
      {
        id: SEC_ADMIN_ID,
        username: secAdminAuth.username,
        passwordHash: initialHash,
        nombreCompleto: secAdminAuth.nombre_completo,
        email: null,
        rol: secAdminAuth.rol,
        tokenVersion: 1,
        activo: true,
        creadoEn: now,
        actualizadoEn: now,
      },
    ],
    [
      VENDEDOR_ID,
      {
        id: VENDEDOR_ID,
        username: vendedorAuth.username,
        passwordHash: initialHash,
        nombreCompleto: vendedorAuth.nombre_completo,
        email: null,
        rol: vendedorAuth.rol,
        tokenVersion: 1,
        activo: true,
        creadoEn: now,
        actualizadoEn: now,
      },
    ],
  ]);

  const store: UsuariosStore = {
    async list(_env, filters) {
      let rows = Array.from(users.values());
      if (filters.soloActivos === 'true') rows = rows.filter((u) => u.activo);
      if (filters.rol) rows = rows.filter((u) => u.rol === filters.rol);
      const total = rows.length;
      if (filters.limit !== undefined) {
        const start = ((filters.page ?? 1) - 1) * filters.limit;
        rows = rows.slice(start, start + filters.limit);
      }
      return { total, rows };
    },
    async listActiveWorkers() {
      return Array.from(users.values())
        .filter((u) => u.activo)
        .map((u) => ({
          id: u.id,
          username: u.username,
          nombreCompleto: u.nombreCompleto,
          rol: u.rol,
          activo: u.activo,
        }));
    },
    async findById(_env, id) {
      return users.get(id) ?? null;
    },
    async existsByUsername(_env, username) {
      return Array.from(users.values()).some((u) => u.username === username);
    },
    async countActiveOwners() {
      return Array.from(users.values()).filter(
        (u) => u.rol === ROLES.ADMINISTRADOR_PROPIETARIO && u.activo,
      ).length;
    },
    async create(_env, params) {
      const ts = new Date();
      const created = {
        id: 'b0000000-0000-0000-0000-000000000099',
        username: params.username,
        passwordHash: params.passwordHash,
        nombreCompleto: params.nombreCompleto,
        email: params.email,
        rol: params.rol,
        tokenVersion: 1,
        activo: true,
        creadoEn: ts,
        actualizadoEn: ts,
      };
      users.set(created.id, created);
      return created;
    },
    async updateProfile(_env, params) {
      const u = users.get(params.id)!;
      u.nombreCompleto = params.nombreCompleto;
      u.email = params.email;
      u.actualizadoEn = new Date();
      return u;
    },
    async updateRole(_env, params) {
      const u = users.get(params.id)!;
      u.rol = params.nuevoRol;
      u.tokenVersion += 1;
      u.actualizadoEn = new Date();
      return u;
    },
    async updateStatus(_env, params) {
      const u = users.get(params.id)!;
      u.activo = params.activo;
      if (!params.activo) u.tokenVersion += 1;
      u.actualizadoEn = new Date();
      return u;
    },
    async resetPassword(_env, params) {
      const u = users.get(params.id)!;
      u.passwordHash = params.passwordHash;
      u.tokenVersion += 1;
      u.actualizadoEn = new Date();
      return u;
    },
  };

  return { users, store };
}

describe('Módulo /api/usuarios — RBAC, Anti-escalada P0, UUID Custom, Passwords 8..72 y Revocación KV', () => {
  let env: EnvBindings;
  let kvStore: Map<string, string>;
  let mock: ReturnType<typeof createMockUsuariosStore>;
  let app: ReturnType<typeof createApp>;
  let ownerToken: string;
  let secAdminToken: string;
  let vendedorToken: string;

  beforeEach(async () => {
    const { kv, store } = createMockKv();
    kvStore = store;
    env = {
      JWT_SECRET: 'test_secret_agrocontrol_cloudflare_2026_32chars',
      NODE_ENV: 'test',
      AGRO_KV: kv,
    };

    await cacheUserSession(env, ownerAuth, true);
    await cacheUserSession(env, secAdminAuth, true);
    await cacheUserSession(env, vendedorAuth, true);

    ownerToken = await signAccessToken(ownerAuth, env);
    secAdminToken = await signAccessToken(secAdminAuth, env);
    vendedorToken = await signAccessToken(vendedorAuth, env);

    mock = createMockUsuariosStore();
    app = createApp({ usuariosStore: mock.store });
  });

  it('rechaza peticiones sin token JWT con 401', async () => {
    const resList = await app.request('/api/usuarios', {}, env);
    expect(resList.status).toBe(401);

    const resWorkers = await app.request('/api/usuarios/trabajadores-activos', {}, env);
    expect(resWorkers.status).toBe(401);

    const resReset = await app.request(
      `/api/usuarios/${VENDEDOR_ID}/reset-password`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: 'PasswordValido123' }),
      },
      env,
    );
    expect(resReset.status).toBe(401);
  });

  it('lista usuarios con cabecera X-Total-Count solo para admins y permite /trabajadores-activos a todos los roles autenticados', async () => {
    // VENDEDOR bloqueado en GET /api/usuarios (403)
    const forbiddenRes = await app.request(
      '/api/usuarios',
      { headers: { Authorization: `Bearer ${vendedorToken}` } },
      env,
    );
    expect(forbiddenRes.status).toBe(403);

    // Propietario recibe X-Total-Count y paginación
    const listRes = await app.request(
      '/api/usuarios?page=1&limit=2',
      { headers: { Authorization: `Bearer ${ownerToken}` } },
      env,
    );
    expect(listRes.status).toBe(200);
    expect(listRes.headers.get('X-Total-Count')).toBe('3');
    expect(listRes.headers.get('X-Page')).toBe('1');
    expect(listRes.headers.get('X-Limit')).toBe('2');
    const items = (await listRes.json()) as Array<Record<string, unknown>>;
    expect(items).toHaveLength(2);
    expect(items[0].passwordHash).toBeUndefined();

    // VENDEDOR sí puede consultar /api/usuarios/trabajadores-activos para selectores del frontend
    const workersRes = await app.request(
      '/api/usuarios/trabajadores-activos',
      { headers: { Authorization: `Bearer ${vendedorToken}` } },
      env,
    );
    expect(workersRes.status).toBe(200);
    const workers = (await workersRes.json()) as Array<{ username: string }>;
    expect(workers).toHaveLength(3);
  });

  it('bloquea con 403 cuando ADMINISTRADOR_SECUNDARIO intenta crear, editar, cambiar rol, desactivar o resetear un ADMINISTRADOR_PROPIETARIO o autopromoverse', async () => {
    // 1. Crear ADMINISTRADOR_PROPIETARIO -> 403
    const createOwner = await app.request(
      '/api/usuarios',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${secAdminToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          username: 'nuevo.propietario',
          password: 'PasswordSegura123',
          nombre_completo: 'Intento Escalada',
          rol: ROLES.ADMINISTRADOR_PROPIETARIO,
        }),
      },
      env,
    );
    expect(createOwner.status).toBe(403);

    // 2. Autopromoverse a ADMINISTRADOR_PROPIETARIO -> 403
    const selfPromote = await app.request(
      `/api/usuarios/${SEC_ADMIN_ID}/rol`,
      {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${secAdminToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ rol: ROLES.ADMINISTRADOR_PROPIETARIO }),
      },
      env,
    );
    expect(selfPromote.status).toBe(403);

    // 3. Editar perfil del ADMINISTRADOR_PROPIETARIO -> 403
    const editOwner = await app.request(
      `/api/usuarios/${OWNER_ID}`,
      {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${secAdminToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ nombre_completo: 'Cambio No Autorizado' }),
      },
      env,
    );
    expect(editOwner.status).toBe(403);

    // 4. Cambiar rol del ADMINISTRADOR_PROPIETARIO -> 403
    const demoteOwner = await app.request(
      `/api/usuarios/${OWNER_ID}/rol`,
      {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${secAdminToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ rol: ROLES.VENDEDOR }),
      },
      env,
    );
    expect(demoteOwner.status).toBe(403);

    // 5. Desactivar al ADMINISTRADOR_PROPIETARIO -> 403
    const disableOwner = await app.request(
      `/api/usuarios/${OWNER_ID}/estado`,
      {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${secAdminToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ activo: false }),
      },
      env,
    );
    expect(disableOwner.status).toBe(403);

    // 6. Resetear contraseña del ADMINISTRADOR_PROPIETARIO -> 403
    const resetOwner = await app.request(
      `/api/usuarios/${OWNER_ID}/reset-password`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${secAdminToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ password: 'HackPassword123!' }),
      },
      env,
    );
    expect(resetOwner.status).toBe(403);
  });

  it('valida UUID inválido con 400 y rechaza contraseñas < 8 o > 72 caracteres con 400', async () => {
    const badUuidRes = await app.request(
      '/api/usuarios/uuid-invalido-123/rol',
      {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${ownerToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ rol: ROLES.VENDEDOR }),
      },
      env,
    );
    expect(badUuidRes.status).toBe(400);
    const badUuidBody = (await badUuidRes.json()) as { code: string };
    expect(badUuidBody.code).toBe('INVALID_UUID');

    // Password < 8 chars en crear usuario -> 400
    const shortCreate = await app.request(
      '/api/usuarios',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${ownerToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          username: 'vendedor.corto',
          password: '1234567',
          nombre_completo: 'Vendedor Corto',
          rol: ROLES.VENDEDOR,
        }),
      },
      env,
    );
    expect(shortCreate.status).toBe(400);

    // Password > 72 chars en reset-password -> 400
    const longReset = await app.request(
      `/api/usuarios/${VENDEDOR_ID}/reset-password`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${ownerToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ password: 'Z'.repeat(73) }),
      },
      env,
    );
    expect(longReset.status).toBe(400);
  });

  it('incrementa token_version y borra user_tv:<id> en AGRO_KV al resetear contraseña o desactivar usuario', async () => {
    const kvKey = userSessionCacheKey(VENDEDOR_ID);
    expect(kvStore.has(kvKey)).toBe(true);

    // 1. Reset password borra clave en AGRO_KV e incrementa tokenVersion
    const resetRes = await app.request(
      `/api/usuarios/${VENDEDOR_ID}/reset-password`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${secAdminToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ password: 'NuevaClaveVendedor2026' }),
      },
      env,
    );
    expect(resetRes.status).toBe(200);
    expect(kvStore.has(kvKey)).toBe(false);
    expect(mock.users.get(VENDEDOR_ID)?.tokenVersion).toBe(2);

    // Recachear sesión y probar desactivación
    await cacheUserSession(env, { ...vendedorAuth, token_version: 2 }, true);
    expect(kvStore.has(kvKey)).toBe(true);

    const disableRes = await app.request(
      `/api/usuarios/${VENDEDOR_ID}/estado`,
      {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${secAdminToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ activo: false }),
      },
      env,
    );
    expect(disableRes.status).toBe(200);
    expect(kvStore.has(kvKey)).toBe(false);
    expect(mock.users.get(VENDEDOR_ID)?.tokenVersion).toBe(3);
  });
});
