import { describe, it, expect, beforeEach } from 'vitest';
import * as bcrypt from 'bcryptjs';
import { createApp } from '../src/index';
import type { AccionAuditoria } from '../src/lib/auditoria';
import type {
  AlmacenesRepository,
  UbicacionRecord,
} from '../src/modules/almacenes/almacenes.repository';
import type {
  AuditoriaItemRecord,
  AuditoriaRepository,
} from '../src/modules/auditoria/auditoria.repository';
import { ANONYMOUS_AUDIT_UUID, type AuthRepository } from '../src/modules/auth/auth.repository';
import { resetLocalLoginRateLimiter } from '../src/modules/auth/auth.routes';
import type {
  UsuarioPublicRecord,
  UsuariosRepository,
} from '../src/modules/usuarios/usuarios.repository';
import { ROLES, type EnvBindings, type RolUsuario } from '../src/types/env';

interface InMemoryUser extends UsuarioPublicRecord {
  passwordHash: string;
}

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

function createInMemorySystem(defaultPasswordHash: string) {
  const now = new Date('2026-12-21T10:00:00.000Z');

  const users = new Map<string, InMemoryUser>([
    [
      '10000000-0000-4000-8000-000000000001',
      {
        id: '10000000-0000-4000-8000-000000000001',
        username: 'alipio.admin',
        passwordHash: defaultPasswordHash,
        nombreCompleto: 'Sr. Alipio Propietario',
        email: 'alipio@agrocontrol.pe',
        rol: ROLES.ADMINISTRADOR_PROPIETARIO,
        tokenVersion: 1,
        activo: true,
        creadoEn: now,
        actualizadoEn: now,
      },
    ],
    [
      '10000000-0000-4000-8000-000000000002',
      {
        id: '10000000-0000-4000-8000-000000000002',
        username: 'admin.oficina',
        passwordHash: defaultPasswordHash,
        nombreCompleto: 'Asistente Oficina',
        email: 'oficina@agrocontrol.pe',
        rol: ROLES.ADMINISTRADOR_SECUNDARIO,
        tokenVersion: 1,
        activo: true,
        creadoEn: now,
        actualizadoEn: now,
      },
    ],
    [
      '10000000-0000-4000-8000-000000000003',
      {
        id: '10000000-0000-4000-8000-000000000003',
        username: 'operador1',
        passwordHash: defaultPasswordHash,
        nombreCompleto: 'Operador Almacén Central',
        email: null,
        rol: ROLES.OPERADOR_ALMACEN,
        tokenVersion: 1,
        activo: true,
        creadoEn: now,
        actualizadoEn: now,
      },
    ],
    [
      '10000000-0000-4000-8000-000000000004',
      {
        id: '10000000-0000-4000-8000-000000000004',
        username: 'vendedor1',
        passwordHash: defaultPasswordHash,
        nombreCompleto: 'Fernando Vendedor Ruta',
        email: null,
        rol: ROLES.VENDEDOR,
        tokenVersion: 1,
        activo: true,
        creadoEn: now,
        actualizadoEn: now,
      },
    ],
    [
      '10000000-0000-4000-8000-000000000005',
      {
        id: '10000000-0000-4000-8000-000000000005',
        username: 'usuario.inactivo',
        passwordHash: defaultPasswordHash,
        nombreCompleto: 'Ex Trabajador',
        email: null,
        rol: ROLES.VENDEDOR,
        tokenVersion: 1,
        activo: false,
        creadoEn: now,
        actualizadoEn: now,
      },
    ],
  ]);

  const audits: AuditoriaItemRecord[] = [];
  const locations = new Map<string, UbicacionRecord>();

  function pushAudit(entry: {
    entidad: string;
    registroId: string;
    accion: AccionAuditoria;
    valorAnterior?: unknown;
    valorNuevo?: unknown;
    usuarioId?: string | null;
    ipOrigen?: string | null;
  }) {
    const actor = entry.usuarioId ? users.get(entry.usuarioId) ?? null : null;
    audits.unshift({
      id: crypto.randomUUID(),
      entidad: entry.entidad,
      registroId: entry.registroId,
      accion: entry.accion,
      valorAnterior: entry.valorAnterior ?? null,
      valorNuevo: entry.valorNuevo ?? null,
      usuarioId: entry.usuarioId ?? null,
      dispositivoId: null,
      ipOrigen: entry.ipOrigen ?? '127.0.0.1',
      fecha: new Date(),
      usuario: actor
        ? {
            id: actor.id,
            username: actor.username,
            nombreCompleto: actor.nombreCompleto,
            rol: actor.rol,
          }
        : null,
    });
  }

  function toPublic(u: InMemoryUser): UsuarioPublicRecord {
    return {
      id: u.id,
      username: u.username,
      nombreCompleto: u.nombreCompleto,
      email: u.email,
      rol: u.rol,
      tokenVersion: u.tokenVersion,
      activo: u.activo,
      creadoEn: u.creadoEn,
      actualizadoEn: u.actualizadoEn,
    };
  }

  const authRepository: AuthRepository = {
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
      pushAudit({
        entidad: audit.entidad,
        registroId: audit.registroId ?? ANONYMOUS_AUDIT_UUID,
        accion: audit.accion,
        valorAnterior: audit.valorAnterior,
        valorNuevo: audit.valorNuevo,
        usuarioId: audit.usuarioId,
        ipOrigen: audit.ipOrigen,
      });
    },
    async updateOwnPassword(_env, { userId, newPasswordHash, ipOrigen }) {
      const u = users.get(userId)!;
      u.passwordHash = newPasswordHash;
      u.tokenVersion += 1;
      u.actualizadoEn = new Date();
      pushAudit({
        entidad: 'usuario',
        registroId: userId,
        accion: 'CAMBIO_PASSWORD',
        usuarioId: userId,
        ipOrigen,
        valorNuevo: { cambio_propio: true, token_version: u.tokenVersion },
      });
      return { tokenVersion: u.tokenVersion };
    },
  };

  const usuariosRepository: UsuariosRepository = {
    async listAll() {
      return Array.from(users.values()).map(toPublic);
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
      const u = users.get(id);
      return u ? toPublic(u) : null;
    },
    async existsByUsername(_env, username) {
      for (const u of users.values()) {
        if (u.username === username) return true;
      }
      return false;
    },
    async countActiveOwners() {
      let total = 0;
      for (const u of users.values()) {
        if (u.rol === ROLES.ADMINISTRADOR_PROPIETARIO && u.activo) total += 1;
      }
      return total;
    },
    async create(_env, params) {
      const id = crypto.randomUUID();
      const ts = new Date();
      const record: InMemoryUser = {
        id,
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
      users.set(id, record);
      pushAudit({
        entidad: 'usuario',
        registroId: id,
        accion: 'INSERT',
        usuarioId: params.actorId,
        ipOrigen: params.ipOrigen,
        valorNuevo: { username: record.username, rol: record.rol },
      });
      return toPublic(record);
    },
    async updateProfile(_env, params) {
      const u = users.get(params.id)!;
      u.nombreCompleto = params.nombreCompleto;
      u.email = params.email;
      u.actualizadoEn = new Date();
      pushAudit({
        entidad: 'usuario',
        registroId: params.id,
        accion: 'UPDATE',
        usuarioId: params.actorId,
        ipOrigen: params.ipOrigen,
        valorAnterior: { nombre_completo: params.anterior.nombreCompleto },
        valorNuevo: { nombre_completo: u.nombreCompleto },
      });
      return toPublic(u);
    },
    async updateRole(_env, params) {
      const u = users.get(params.id)!;
      u.rol = params.nuevoRol;
      u.tokenVersion += 1;
      u.actualizadoEn = new Date();
      pushAudit({
        entidad: 'usuario',
        registroId: params.id,
        accion: 'UPDATE',
        usuarioId: params.actorId,
        ipOrigen: params.ipOrigen,
        valorAnterior: { rol: params.rolAnterior },
        valorNuevo: { rol: params.nuevoRol },
      });
      return toPublic(u);
    },
    async updateStatus(_env, params) {
      const u = users.get(params.id)!;
      u.activo = params.activo;
      if (!params.activo) u.tokenVersion += 1;
      u.actualizadoEn = new Date();
      pushAudit({
        entidad: 'usuario',
        registroId: params.id,
        accion: 'UPDATE',
        usuarioId: params.actorId,
        ipOrigen: params.ipOrigen,
        valorAnterior: { activo: params.activoAnterior },
        valorNuevo: { activo: params.activo },
      });
      return toPublic(u);
    },
    async resetPassword(_env, params) {
      const u = users.get(params.id)!;
      u.passwordHash = params.passwordHash;
      u.tokenVersion += 1;
      u.actualizadoEn = new Date();
      pushAudit({
        entidad: 'usuario',
        registroId: params.id,
        accion: 'RESET_PASSWORD',
        usuarioId: params.actorId,
        ipOrigen: params.ipOrigen,
        valorNuevo: { restablecido_por: params.actorUsername },
      });
      return toPublic(u);
    },
  };

  const auditoriaRepository: AuditoriaRepository = {
    async queryPage(_env, filters) {
      let filtered = [...audits];
      if (filters.entidad) {
        filtered = filtered.filter((a) => a.entidad === filters.entidad);
      }
      if (filters.accion) {
        filtered = filtered.filter((a) => a.accion === filters.accion);
      }
      if (filters.usuario_id) {
        filtered = filtered.filter((a) => a.usuarioId === filters.usuario_id);
      }
      if (filters.registro_id) {
        filtered = filtered.filter((a) => a.registroId === filters.registro_id);
      }
      const total = filtered.length;
      const start = (filters.page - 1) * filters.limit;
      const items = filtered.slice(start, start + filters.limit);
      return { total, items };
    },
  };

  const almacenesRepository: AlmacenesRepository = {
    async list(_env, filters) {
      let list = Array.from(locations.values());
      if (filters.tipo) list = list.filter((l) => l.tipo === filters.tipo);
      if (filters.padreId) list = list.filter((l) => l.padreId === filters.padreId);
      if (filters.soloActivos) list = list.filter((l) => l.activo);
      return list.map((l) => ({
        ...l,
        hijos: Array.from(locations.values())
          .filter((c) => c.padreId === l.id && c.activo)
          .map((c) => ({
            id: c.id,
            codigo: c.codigo,
            nombre: c.nombre,
            tipo: c.tipo,
            activo: c.activo,
          })),
      }));
    },
    async findById(_env, id) {
      const found = locations.get(id);
      if (!found) return null;
      const padre = found.padreId ? locations.get(found.padreId) ?? null : null;
      return {
        ...found,
        padre: padre
          ? {
              id: padre.id,
              codigo: padre.codigo,
              nombre: padre.nombre,
              tipo: padre.tipo,
              activo: padre.activo,
            }
          : null,
        hijos: Array.from(locations.values())
          .filter((c) => c.padreId === found.id)
          .map((c) => ({
            id: c.id,
            codigo: c.codigo,
            nombre: c.nombre,
            tipo: c.tipo,
            activo: c.activo,
          })),
      };
    },
    async findByCodigo(_env, codigo, excludeId) {
      for (const l of locations.values()) {
        if (l.codigo === codigo && l.id !== excludeId) return { ...l };
      }
      return null;
    },
    async create(_env, params) {
      const ts = new Date();
      const rec: UbicacionRecord = {
        id: crypto.randomUUID(),
        tipo: params.tipo,
        padreId: params.padreId,
        codigo: params.codigo,
        nombre: params.nombre,
        vehiculoId: null,
        trabajadorId: null,
        activo: true,
        creadoEn: ts,
        actualizadoEn: ts,
      };
      locations.set(rec.id, rec);
      pushAudit({
        entidad: 'ubicacion',
        registroId: rec.id,
        accion: 'INSERT',
        usuarioId: params.actorId,
        ipOrigen: params.ipOrigen,
        valorNuevo: { codigo: rec.codigo, tipo: rec.tipo },
      });
      return rec;
    },
    async update(_env, params) {
      const rec = locations.get(params.id)!;
      rec.codigo = params.codigo;
      rec.nombre = params.nombre;
      rec.padreId = params.padreId;
      rec.activo = params.activo;
      rec.actualizadoEn = new Date();
      pushAudit({
        entidad: 'ubicacion',
        registroId: rec.id,
        accion: 'UPDATE',
        usuarioId: params.actorId,
        ipOrigen: params.ipOrigen,
        valorAnterior: { nombre: params.anterior.nombre, activo: params.anterior.activo },
        valorNuevo: { nombre: rec.nombre, activo: rec.activo },
      });
      return rec;
    },
  };

  return {
    users,
    audits,
    locations,
    deps: {
      authRepository,
      usuariosRepository,
      auditoriaRepository,
      almacenesRepository,
    },
  };
}

const seedHash = bcrypt.hashSync('AgroControl2026*', 10);

describe('Bloque B (Entregable Día 2 — Dev 1): Auth, Usuarios, Auditoría y Almacenes', () => {
  let env: EnvBindings;
  let system: ReturnType<typeof createInMemorySystem>;
  let app: ReturnType<typeof createApp>;

  beforeEach(() => {
    resetLocalLoginRateLimiter();
    const { kv } = createMockKv();
    env = {
      JWT_SECRET: 'test_secret_agrocontrol_cloudflare_2026_32chars',
      NODE_ENV: 'test',
      CORS_ORIGINS: 'http://localhost:5173',
      LOGIN_RATE_LIMIT_MAX: '20',
      AGRO_KV: kv,
    };
    system = createInMemorySystem(seedHash);
    app = createApp(system.deps);
  });

  async function loginAs(username: string, password = 'AgroControl2026*') {
    const res = await app.request(
      '/api/auth/login',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      },
      env,
    );
    const body = (await res.json()) as {
      access_token: string;
      token_type: string;
      usuario: { id: string; username: string; rol: RolUsuario; activo: boolean };
    };
    return { res, body };
  }

  describe('1. /api/auth (Login, Perfil, Cambio de contraseña propio, Rate Limit y Eliminación admin-only)', () => {
    it('permite login válido, consulta /api/auth/perfil, audita intentos y elimina /api/auth/admin-only', async () => {
      const { res, body } = await loginAs('alipio.admin');
      expect(res.status).toBe(200);
      expect(body.token_type).toBe('Bearer');
      expect(body.usuario.username).toBe('alipio.admin');
      expect(body.usuario.rol).toBe(ROLES.ADMINISTRADOR_PROPIETARIO);
      expect(body.usuario.activo).toBe(true);

      // Perfil autenticado
      const perfilRes = await app.request(
        '/api/auth/perfil',
        { headers: { Authorization: `Bearer ${body.access_token}` } },
        env,
      );
      expect(perfilRes.status).toBe(200);
      const perfil = (await perfilRes.json()) as { email: string; activo: boolean };
      expect(perfil.email).toBe('alipio@agrocontrol.pe');
      expect(perfil.activo).toBe(true);

      // /api/auth/admin-only fue eliminado por auditoría
      const adminOnlyRes = await app.request(
        '/api/auth/admin-only',
        { headers: { Authorization: `Bearer ${body.access_token}` } },
        env,
      );
      expect(adminOnlyRes.status).toBe(404);

      // Fallos de login auditados
      const badPass = await loginAs('alipio.admin', 'ClaveMala123');
      expect(badPass.res.status).toBe(401);

      const disabled = await loginAs('usuario.inactivo');
      expect(disabled.res.status).toBe(401);

      const unknown = await loginAs('fantasma.xyz');
      expect(unknown.res.status).toBe(401);

      expect(system.audits.filter((a) => a.entidad === 'auth' && a.accion === 'LOGIN')).toHaveLength(
        4,
      );
    });

    it('permite cambio de contraseña propio e invalida de inmediato el token anterior en AGRO_KV', async () => {
      const { body: initialLogin } = await loginAs('vendedor1');
      const oldToken = initialLogin.access_token;

      // Rechaza contraseña actual incorrecta
      const wrongCurrent = await app.request(
        '/api/auth/cambiar-password',
        {
          method: 'PATCH',
          headers: {
            Authorization: `Bearer ${oldToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            password_actual: 'Incorrecta123',
            password_nueva: 'NuevaClaveSegura2026!',
          }),
        },
        env,
      );
      expect(wrongCurrent.status).toBe(401);

      // Cambio exitoso
      const changeRes = await app.request(
        '/api/auth/cambiar-password',
        {
          method: 'PATCH',
          headers: {
            Authorization: `Bearer ${oldToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            password_actual: 'AgroControl2026*',
            password_nueva: 'NuevaClaveSegura2026!',
          }),
        },
        env,
      );
      expect(changeRes.status).toBe(200);
      const changeBody = (await changeRes.json()) as { access_token: string };
      expect(changeBody.access_token).toBeTruthy();

      // El JWT viejo queda revocado al instante (incluso con AGRO_KV activo)
      const oldTokenCheck = await app.request(
        '/api/auth/perfil',
        { headers: { Authorization: `Bearer ${oldToken}` } },
        env,
      );
      expect(oldTokenCheck.status).toBe(401);

      // El nuevo JWT funciona
      const newTokenCheck = await app.request(
        '/api/auth/perfil',
        { headers: { Authorization: `Bearer ${changeBody.access_token}` } },
        env,
      );
      expect(newTokenCheck.status).toBe(200);
    });

    it('bloquea ataques de fuerza bruta con 429 Too Many Requests al superar el límite por IP', async () => {
      const strictEnv: EnvBindings = {
        ...env,
        LOGIN_RATE_LIMIT_MAX: '3',
      };

      for (let i = 0; i < 3; i++) {
        const r = await app.request(
          '/api/auth/login',
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'CF-Connecting-IP': '190.12.34.56',
            },
            body: JSON.stringify({ username: 'alipio.admin', password: 'mal' }),
          },
          strictEnv,
        );
        expect(r.status).toBe(401);
      }

      const throttled = await app.request(
        '/api/auth/login',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'CF-Connecting-IP': '190.12.34.56',
          },
          body: JSON.stringify({ username: 'alipio.admin', password: 'AgroControl2026*' }),
        },
        strictEnv,
      );
      expect(throttled.status).toBe(429);
    });
  });

  describe('2. /api/usuarios (Anti-escalada P0 de ADMINISTRADOR_SECUNDARIO, RBAC y Revocación JWT)', () => {
    it('impide que ADMINISTRADOR_SECUNDARIO cree, modifique, desactive, cambie rol o resetee clave de ADMINISTRADOR_PROPIETARIO o se autopromueva', async () => {
      const { body: secLogin } = await loginAs('admin.oficina');
      const secToken = secLogin.access_token;
      const propietarioId = '10000000-0000-4000-8000-000000000001';
      const secundarioId = '10000000-0000-4000-8000-000000000002';

      // 1) Intentar crear otro ADMINISTRADOR_PROPIETARIO
      const createOwner = await app.request(
        '/api/usuarios',
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${secToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            username: 'falso.dueno',
            password: 'Password123*',
            nombre_completo: 'Intento Escalada',
            rol: ROLES.ADMINISTRADOR_PROPIETARIO,
          }),
        },
        env,
      );
      expect(createOwner.status).toBe(403);

      // 2) Intentar autopromoverse a ADMINISTRADOR_PROPIETARIO
      const selfPromote = await app.request(
        `/api/usuarios/${secundarioId}/rol`,
        {
          method: 'PATCH',
          headers: {
            Authorization: `Bearer ${secToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ rol: ROLES.ADMINISTRADOR_PROPIETARIO }),
        },
        env,
      );
      expect(selfPromote.status).toBe(403);

      // 3) Intentar editar datos del propietario
      const editOwner = await app.request(
        `/api/usuarios/${propietarioId}`,
        {
          method: 'PATCH',
          headers: {
            Authorization: `Bearer ${secToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ nombre_completo: 'Modificado' }),
        },
        env,
      );
      expect(editOwner.status).toBe(403);

      // 4) Intentar desactivar al propietario
      const disableOwner = await app.request(
        `/api/usuarios/${propietarioId}/estado`,
        {
          method: 'PATCH',
          headers: {
            Authorization: `Bearer ${secToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ activo: false }),
        },
        env,
      );
      expect(disableOwner.status).toBe(403);

      // 5) Intentar resetear la contraseña del propietario
      const resetOwner = await app.request(
        `/api/usuarios/${propietarioId}/reset-password`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${secToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ password: 'HackPassword123' }),
        },
        env,
      );
      expect(resetOwner.status).toBe(403);
    });

    it('permite crear vendedores, protege al único propietario activo y revoca JWT al resetear clave o desactivar', async () => {
      const { body: ownerLogin } = await loginAs('alipio.admin');
      const ownerToken = ownerLogin.access_token;
      const propietarioId = ownerLogin.usuario.id;

      // Bloquea degradar al único propietario activo
      const demoteLastOwner = await app.request(
        `/api/usuarios/${propietarioId}/rol`,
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
      expect(demoteLastOwner.status).toBe(400);

      // Crear nuevo vendedor
      const createSeller = await app.request(
        '/api/usuarios',
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${ownerToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            username: 'vendedor.nuevo',
            password: 'ClaveInicial123',
            nombre_completo: 'Yuber Vendedor',
            email: '',
            rol: ROLES.VENDEDOR,
          }),
        },
        env,
      );
      expect(createSeller.status).toBe(201);
      const seller = (await createSeller.json()) as {
        id: string;
        username: string;
        passwordHash?: string;
      };
      expect(seller.passwordHash).toBeUndefined();

      // Vendedor inicia sesión (su sesión queda cacheada en AGRO_KV)
      const { body: sellerLogin } = await loginAs('vendedor.nuevo', 'ClaveInicial123');
      const sellerToken = sellerLogin.access_token;

      // Vendedor tiene prohibido GET /api/usuarios (403)
      const sellerListRes = await app.request(
        '/api/usuarios',
        { headers: { Authorization: `Bearer ${sellerToken}` } },
        env,
      );
      expect(sellerListRes.status).toBe(403);

      // Admin resetea la clave del vendedor -> revoca de inmediato sellerToken
      const resetRes = await app.request(
        `/api/usuarios/${seller.id}/reset-password`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${ownerToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ password: 'ClaveReseteada456!' }),
        },
        env,
      );
      expect(resetRes.status).toBe(200);

      const revokedCheck = await app.request(
        '/api/auth/perfil',
        { headers: { Authorization: `Bearer ${sellerToken}` } },
        env,
      );
      expect(revokedCheck.status).toBe(401);
      const revokedBody = (await revokedCheck.json()) as { code: string };
      expect(revokedBody.code).toBe('TOKEN_REVOKED');
    });
  });

  describe('3. /api/auditoria (Filtros, Paginación y RBAC)', () => {
    it('restringe /api/auditoria a administradores y soporta filtros + paginación', async () => {
      const { body: ownerLogin } = await loginAs('alipio.admin');
      const { body: sellerLogin } = await loginAs('vendedor1');

      const forbiddenRes = await app.request(
        '/api/auditoria',
        { headers: { Authorization: `Bearer ${sellerLogin.access_token}` } },
        env,
      );
      expect(forbiddenRes.status).toBe(403);

      const auditRes = await app.request(
        '/api/auditoria?entidad=auth&accion=LOGIN&page=1&limit=10',
        { headers: { Authorization: `Bearer ${ownerLogin.access_token}` } },
        env,
      );
      expect(auditRes.status).toBe(200);
      const auditBody = (await auditRes.json()) as {
        total: number;
        page: number;
        limit: number;
        items: Array<{ entidad: string; accion: string }>;
      };
      expect(auditBody.total).toBeGreaterThanOrEqual(2);
      expect(auditBody.items.every((i) => i.entidad === 'auth' && i.accion === 'LOGIN')).toBe(
        true,
      );
    });
  });

  describe('4. /api/almacenes (Jerarquía ALMACEN -> ZONA, Unicidad y RBAC)', () => {
    it('crea almacenes y zonas respetando reglas jerárquicas y permisos por rol', async () => {
      const { body: operadorLogin } = await loginAs('operador1');
      const { body: sellerLogin } = await loginAs('vendedor1');
      const operadorToken = operadorLogin.access_token;

      // Vendedor no puede crear almacenes (403)
      const sellerCreate = await app.request(
        '/api/almacenes',
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${sellerLogin.access_token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ tipo: 'ALMACEN', codigo: 'alm-x', nombre: 'No Autorizado' }),
        },
        env,
      );
      expect(sellerCreate.status).toBe(403);

      // Operador crea Almacén 1 (código normalizado a mayúsculas)
      const almRes = await app.request(
        '/api/almacenes',
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${operadorToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            tipo: 'ALMACEN',
            codigo: 'alm-01',
            nombre: 'Almacén Principal Fertilizantes',
          }),
        },
        env,
      );
      expect(almRes.status).toBe(201);
      const almacen = (await almRes.json()) as { id: string; codigo: string };
      expect(almacen.codigo).toBe('ALM-01');

      // ZONA sin padre_id falla con 400
      const orphanZone = await app.request(
        '/api/almacenes',
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${operadorToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            tipo: 'ZONA',
            codigo: 'ZONA-PEST',
            nombre: 'Zona Pesticidas',
          }),
        },
        env,
      );
      expect(orphanZone.status).toBe(400);

      // ZONA válida asociada al ALMACEN padre
      const zoneRes = await app.request(
        '/api/almacenes',
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${operadorToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            tipo: 'ZONA',
            codigo: 'zona-pest',
            nombre: 'Zona Pesticidas',
            padre_id: almacen.id,
          }),
        },
        env,
      );
      expect(zoneRes.status).toBe(201);

      // Código duplicado falla con 409
      const dupRes = await app.request(
        '/api/almacenes',
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${operadorToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            tipo: 'ALMACEN',
            codigo: 'ALM-01',
            nombre: 'Duplicado',
          }),
        },
        env,
      );
      expect(dupRes.status).toBe(409);

      // Vendedor sí puede listar almacenes activos y ver sus zonas hijas
      const listRes = await app.request(
        '/api/almacenes?tipo=ALMACEN&soloActivos=true',
        { headers: { Authorization: `Bearer ${sellerLogin.access_token}` } },
        env,
      );
      expect(listRes.status).toBe(200);
      const listBody = (await listRes.json()) as Array<{
        codigo: string;
        other_ubicacion: Array<{ codigo: string }>;
      }>;
      expect(listBody).toHaveLength(1);
      expect(listBody[0].other_ubicacion).toHaveLength(1);
      expect(listBody[0].other_ubicacion[0].codigo).toBe('ZONA-PEST');
    });
  });
});
