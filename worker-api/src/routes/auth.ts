import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { eq, sql } from 'drizzle-orm';
import { withDb } from '../db/client';
import { usuario } from '../db/schema';
import { registrarAuditoria, type RegistroAuditoriaInput } from '../lib/auditoria';
import { hashPassword, verifyDummyPassword, verifyPassword } from '../lib/password';
import {
  authMiddleware,
  cacheUserSession,
  invalidateUserSessionCache,
  signAccessToken,
} from '../middleware/auth';
import { AppError } from '../middleware/error-handler';
import { parseJsonBody } from '../middleware/validate';
import type { AppContext, AuthUser, EnvBindings, RolUsuario } from '../types/env';

export const ANONYMOUS_AUDIT_UUID = '00000000-0000-0000-0000-000000000000';

const LOGIN_WINDOW_SECONDS = 900; // 15 minutos
const LOGIN_WINDOW_MS = LOGIN_WINDOW_SECONDS * 1000;
const DEFAULT_MAX_LOGIN_ATTEMPTS = 5;
const MAX_LOGIN_ATTEMPTS_PER_IP = 25;
const MAX_LOGIN_BODY_BYTES = 2048;
const USERNAME_SAFE_REGEX = /^[a-z0-9._@+-]{2,80}$/;

const localLoginAttempts = new Map<string, { count: number; resetAt: number }>();

export function resetLocalLoginRateLimiter(): void {
  localLoginAttempts.clear();
}

export const passwordStrengthSchema = z
  .string({ error: 'La contraseña debe ser una cadena de texto.' })
  .min(8, 'La contraseña debe tener al menos 8 caracteres.')
  .max(72, 'La contraseña no debe exceder 72 caracteres.');

export const loginSchema = z.object({
  username: z
    .string({ error: 'El nombre de usuario debe ser una cadena de texto.' })
    .trim()
    .transform((v) => v.toLowerCase().slice(0, 80))
    .refine((v) => USERNAME_SAFE_REGEX.test(v), {
      message: 'Formato de nombre de usuario inválido.',
    }),
  password: z
    .string({ error: 'La contraseña debe ser una cadena de texto.' })
    .min(1, 'La contraseña es obligatoria.')
    .max(128, 'La contraseña excede la longitud permitida.'),
});

export const cambiarPasswordPropioSchema = z
  .preprocess((val) => {
    if (val && typeof val === 'object' && !Array.isArray(val)) {
      const obj = val as Record<string, unknown>;
      if (obj.password_nueva === undefined && obj.nueva_password !== undefined) {
        return { ...obj, password_nueva: obj.nueva_password };
      }
    }
    return val;
  }, z.object({
    password_actual: z
      .string({ error: 'La contraseña actual debe ser una cadena de texto.' })
      .min(1, 'La contraseña actual es obligatoria.'),
    password_nueva: passwordStrengthSchema,
  }))
  .refine((data) => data.password_actual !== data.password_nueva, {
    message: 'La nueva contraseña debe ser diferente a la contraseña actual.',
    path: ['password_nueva'],
  });

export interface AuthUserRecord {
  id: string;
  username: string;
  passwordHash: string;
  nombreCompleto: string;
  email: string | null;
  rol: RolUsuario;
  tokenVersion: number;
  activo: boolean;
}

export interface AuthStore {
  findByUsername(env: EnvBindings, username: string): Promise<AuthUserRecord | null>;
  findById(env: EnvBindings, id: string): Promise<AuthUserRecord | null>;
  recordLoginAudit(
    env: EnvBindings,
    audit: Omit<RegistroAuditoriaInput, 'registroId'> & { registroId?: string },
  ): Promise<void>;
  updateOwnPassword(
    env: EnvBindings,
    params: { userId: string; newPasswordHash: string; ipOrigen: string },
  ): Promise<{ tokenVersion: number }>;
  upgradePasswordHash?(
    env: EnvBindings,
    userId: string,
    newPasswordHash: string,
  ): Promise<void>;
}

export const drizzleAuthStore: AuthStore = {
  async findByUsername(env, username) {
    return withDb(env, async (db) => {
      const rows = await db
        .select({
          id: usuario.id,
          username: usuario.username,
          passwordHash: usuario.passwordHash,
          nombreCompleto: usuario.nombreCompleto,
          email: usuario.email,
          rol: usuario.rol,
          tokenVersion: usuario.tokenVersion,
          activo: usuario.activo,
        })
        .from(usuario)
        .where(eq(usuario.username, username))
        .limit(1);

      const row = rows[0];
      return row ? { ...row, rol: row.rol as RolUsuario } : null;
    });
  },

  async findById(env, id) {
    return withDb(env, async (db) => {
      const rows = await db
        .select({
          id: usuario.id,
          username: usuario.username,
          passwordHash: usuario.passwordHash,
          nombreCompleto: usuario.nombreCompleto,
          email: usuario.email,
          rol: usuario.rol,
          tokenVersion: usuario.tokenVersion,
          activo: usuario.activo,
        })
        .from(usuario)
        .where(eq(usuario.id, id))
        .limit(1);

      const row = rows[0];
      return row ? { ...row, rol: row.rol as RolUsuario } : null;
    });
  },

  async recordLoginAudit(env, audit) {
    try {
      await withDb(env, async (db) => {
        await db.transaction(async (tx) => {
          await registrarAuditoria(tx, {
            ...audit,
            registroId: audit.registroId ?? ANONYMOUS_AUDIT_UUID,
          });
        });
      });
    } catch {
      // Fallo de escritura en bitácora de intento de login no debe revelar errores internos
    }
  },

  async updateOwnPassword(env, { userId, newPasswordHash, ipOrigen }) {
    return withDb(env, async (db) => {
      return db.transaction(async (tx) => {
        const updated = await tx
          .update(usuario)
          .set({
            passwordHash: newPasswordHash,
            tokenVersion: sql`${usuario.tokenVersion} + 1`,
            actualizadoEn: new Date(),
          })
          .where(eq(usuario.id, userId))
          .returning({ tokenVersion: usuario.tokenVersion });

        const nextVersion = updated[0]?.tokenVersion ?? 2;

        await registrarAuditoria(tx, {
          entidad: 'usuario',
          registroId: userId,
          accion: 'CAMBIO_PASSWORD',
          usuarioId: userId,
          ipOrigen,
          valorNuevo: {
            cambio_propio: true,
            token_version: nextVersion,
          },
        });

        return { tokenVersion: nextVersion };
      });
    });
  },

  async upgradePasswordHash(env, userId, newPasswordHash) {
    await withDb(env, async (db) => {
      await db
        .update(usuario)
        .set({
          passwordHash: newPasswordHash,
          actualizadoEn: new Date(),
        })
        .where(eq(usuario.id, userId));
    });
  },
};

function getConfiguredLoginLimit(env: EnvBindings): number | null {
  const configuredMax =
    env.LOGIN_RATE_LIMIT_MAX !== undefined
      ? Number.parseInt(env.LOGIN_RATE_LIMIT_MAX, 10)
      : DEFAULT_MAX_LOGIN_ATTEMPTS;

  if (Number.isNaN(configuredMax) || configuredMax <= 0) {
    return null;
  }
  return configuredMax;
}

/**
 * Doble Rate-Limit distribuido en Cloudflare KV (lectura paralela con Promise.all):
 *  - rl:login:<ip>:<username> -> máx 5 fallos / 15 min
 *  - rl:login_ip:<ip>         -> máx 25 fallos / 15 min (frena password spraying)
 * Fail-open controlado si KV presenta fallo transitorio.
 */
async function checkLoginRateLimit(
  c: Context<AppContext>,
  clientIp: string,
  username: string,
  store: AuthStore,
): Promise<void> {
  const maxPerUser = getConfiguredLoginLimit(c.env);
  if (maxPerUser === null) return;

  const maxPerIp = Math.max(MAX_LOGIN_ATTEMPTS_PER_IP, maxPerUser * 5);
  const now = Date.now();
  const userKey = `rl:login:${clientIp}:${username}`;
  const ipKey = `rl:login_ip:${clientIp}`;

  let userFails = 0;
  let ipFails = 0;

  if (c.env.AGRO_KV) {
    try {
      const [userRaw, ipRaw] = await Promise.all([
        c.env.AGRO_KV.get<{ count: number; resetAt: number }>(userKey, 'json'),
        c.env.AGRO_KV.get<{ count: number; resetAt: number }>(ipKey, 'json'),
      ]);
      if (userRaw && userRaw.resetAt > now) userFails = userRaw.count;
      if (ipRaw && ipRaw.resetAt > now) ipFails = ipRaw.count;
    } catch {
      // Fail-open controlado ante error transitorio de KV
      return;
    }
  } else {
    const uEntry = localLoginAttempts.get(userKey);
    const iEntry = localLoginAttempts.get(ipKey);
    if (uEntry && uEntry.resetAt > now) userFails = uEntry.count;
    if (iEntry && iEntry.resetAt > now) ipFails = iEntry.count;
  }

  if (userFails >= maxPerUser || ipFails >= maxPerIp) {
    c.header('Retry-After', String(LOGIN_WINDOW_SECONDS));
    const auditPromise = store.recordLoginAudit(c.env, {
      entidad: 'auth',
      registroId: ANONYMOUS_AUDIT_UUID,
      accion: 'LOGIN',
      ipOrigen: clientIp,
      valorNuevo: {
        resultado: 'BLOQUEADO_RATE_LIMIT',
        username,
        userFails,
        ipFails,
      },
    });
    try {
      c.executionCtx.waitUntil(auditPromise);
    } catch {
      await auditPromise;
    }

    throw new AppError(
      429,
      'Demasiados intentos fallidos de inicio de sesión. Intente nuevamente en 15 minutos.',
      'TOO_MANY_REQUESTS',
    );
  }
}

async function incrementFailedLoginCounters(
  env: EnvBindings,
  clientIp: string,
  username: string,
): Promise<void> {
  if (getConfiguredLoginLimit(env) === null) return;

  const now = Date.now();
  const userKey = `rl:login:${clientIp}:${username}`;
  const ipKey = `rl:login_ip:${clientIp}`;

  if (env.AGRO_KV) {
    try {
      const [userRaw, ipRaw] = await Promise.all([
        env.AGRO_KV.get<{ count: number; resetAt: number }>(userKey, 'json'),
        env.AGRO_KV.get<{ count: number; resetAt: number }>(ipKey, 'json'),
      ]);

      const nextUser =
        userRaw && userRaw.resetAt > now
          ? { count: userRaw.count + 1, resetAt: userRaw.resetAt }
          : { count: 1, resetAt: now + LOGIN_WINDOW_MS };
      const nextIp =
        ipRaw && ipRaw.resetAt > now
          ? { count: ipRaw.count + 1, resetAt: ipRaw.resetAt }
          : { count: 1, resetAt: now + LOGIN_WINDOW_MS };

      await Promise.all([
        env.AGRO_KV.put(userKey, JSON.stringify(nextUser), {
          expirationTtl: Math.max(60, Math.ceil((nextUser.resetAt - now) / 1000)),
        }),
        env.AGRO_KV.put(ipKey, JSON.stringify(nextIp), {
          expirationTtl: Math.max(60, Math.ceil((nextIp.resetAt - now) / 1000)),
        }),
      ]);
      return;
    } catch {
      return;
    }
  }

  for (const key of [userKey, ipKey]) {
    const entry = localLoginAttempts.get(key);
    if (!entry || entry.resetAt <= now) {
      localLoginAttempts.set(key, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
    } else {
      entry.count += 1;
    }
  }
}

async function clearUserLoginCounter(
  env: EnvBindings,
  clientIp: string,
  username: string,
): Promise<void> {
  const userKey = `rl:login:${clientIp}:${username}`;
  if (env.AGRO_KV) {
    try {
      await env.AGRO_KV.delete(userKey);
    } catch {
      // Ignorar error transitorio
    }
  } else {
    localLoginAttempts.delete(userKey);
  }
}

export function createAuthRoutes(store: AuthStore = drizzleAuthStore) {
  const router = new Hono<AppContext>();

  // POST /api/auth/login
  router.post('/login', async (c) => {
    const clientIp = c.get('clientIp') ?? '127.0.0.1';

    // 1. Validación rápida de tamaño del payload (rechaza > 2048 bytes con HTTP 413 antes de parsear)
    const contentLengthHeader = c.req.header('content-length');
    if (contentLengthHeader) {
      const parsedLen = Number.parseInt(contentLengthHeader, 10);
      if (Number.isFinite(parsedLen) && parsedLen > MAX_LOGIN_BODY_BYTES) {
        throw new AppError(413, 'El cuerpo de la solicitud excede el límite permitido.', 'PAYLOAD_TOO_LARGE');
      }
    }

    const { username, password } = await parseJsonBody(c, loginSchema);

    // 2. Doble Rate-Limit paralelo en AGRO_KV (IP+usuario y IP global)
    await checkLoginRateLimit(c, clientIp, username, store);

    const found = await store.findByUsername(c.env, username);

    // Regla anti-enumeración: usuario inexistente o inactivo devuelve SIEMPRE 'Credenciales inválidas.'
    if (!found) {
      await verifyDummyPassword(password);
      await incrementFailedLoginCounters(c.env, clientIp, username);
      await store.recordLoginAudit(c.env, {
        entidad: 'auth',
        registroId: ANONYMOUS_AUDIT_UUID,
        accion: 'LOGIN',
        ipOrigen: clientIp,
        valorNuevo: {
          resultado: 'FALLIDO',
          motivo: 'USUARIO_NO_EXISTE',
          username,
        },
      });
      throw new AppError(401, 'Credenciales inválidas.', 'INVALID_CREDENTIALS');
    }

    if (!found.activo) {
      await verifyDummyPassword(password);
      await incrementFailedLoginCounters(c.env, clientIp, username);
      await store.recordLoginAudit(c.env, {
        entidad: 'auth',
        registroId: found.id,
        usuarioId: found.id,
        accion: 'LOGIN',
        ipOrigen: clientIp,
        valorNuevo: {
          resultado: 'FALLIDO',
          motivo: 'CUENTA_INACTIVA',
          username: found.username,
        },
      });
      throw new AppError(401, 'Credenciales inválidas.', 'INVALID_CREDENTIALS');
    }

    const { valid: passwordValid, needsRehash } = await verifyPassword(
      password,
      found.passwordHash,
    );
    if (!passwordValid) {
      await incrementFailedLoginCounters(c.env, clientIp, username);
      await store.recordLoginAudit(c.env, {
        entidad: 'auth',
        registroId: found.id,
        usuarioId: found.id,
        accion: 'LOGIN',
        ipOrigen: clientIp,
        valorNuevo: {
          resultado: 'FALLIDO',
          motivo: 'PASSWORD_INCORRECTO',
          username: found.username,
        },
      });
      throw new AppError(401, 'Credenciales inválidas.', 'INVALID_CREDENTIALS');
    }

    // Migración transparente de bcrypt legacy -> WebCrypto PBKDF2-SHA256 (~3ms en siguientes logins)
    if (needsRehash && store.upgradePasswordHash) {
      try {
        const upgradedHash = await hashPassword(password);
        await store.upgradePasswordHash(c.env, found.id, upgradedHash);
      } catch {
        // No bloquear el login si falla la actualización silenciosa del hash
      }
    }

    const authUser: AuthUser = {
      id: found.id,
      username: found.username,
      nombre_completo: found.nombreCompleto,
      rol: found.rol,
      token_version: found.tokenVersion,
    };

    const accessToken = await signAccessToken(authUser, c.env);

    // Ejecutar limpieza de rate-limit, auditoría de login y caché KV en segundo plano (waitUntil)
    const backgroundWork = Promise.all([
      clearUserLoginCounter(c.env, clientIp, username),
      cacheUserSession(c.env, authUser, true),
      store.recordLoginAudit(c.env, {
        entidad: 'auth',
        registroId: found.id,
        usuarioId: found.id,
        accion: 'LOGIN',
        ipOrigen: clientIp,
        valorNuevo: {
          resultado: 'EXITOSO',
          username: found.username,
          rol: found.rol,
        },
      }),
    ]);

    try {
      c.executionCtx.waitUntil(backgroundWork);
    } catch {
      await backgroundWork;
    }

    return c.json({
      access_token: accessToken,
      token_type: 'Bearer',
      usuario: {
        id: found.id,
        username: found.username,
        nombre_completo: found.nombreCompleto,
        email: found.email,
        rol: found.rol,
        activo: found.activo,
      },
    });
  });

  // GET /api/auth/perfil
  router.get('/perfil', authMiddleware, async (c) => {
    const sessionUser = c.get('user')!;
    const hasDb = Boolean(c.env.HYPERDRIVE?.connectionString ?? c.env.DATABASE_URL);

    if (!hasDb && store === drizzleAuthStore) {
      return c.json({
        id: sessionUser.id,
        username: sessionUser.username,
        nombre_completo: sessionUser.nombre_completo,
        email: null,
        rol: sessionUser.rol,
        activo: true,
      });
    }

    const found = await store.findById(c.env, sessionUser.id);
    if (!found || !found.activo) {
      throw new AppError(
        401,
        'La sesión fue revocada o la cuenta está inactiva.',
        'TOKEN_REVOKED',
      );
    }

    return c.json({
      id: found.id,
      username: found.username,
      nombre_completo: found.nombreCompleto,
      email: found.email,
      rol: found.rol,
      activo: found.activo,
    });
  });

  // PATCH (y POST) /api/auth/cambiar-password
  const cambiarPasswordHandler = async (c: Context<AppContext>) => {
    const sessionUser = c.get('user')!;
    const clientIp = c.get('clientIp') ?? '127.0.0.1';
    const { password_actual, password_nueva } = await parseJsonBody(
      c,
      cambiarPasswordPropioSchema,
    );

    const found = await store.findById(c.env, sessionUser.id);
    if (!found || !found.activo) {
      throw new AppError(
        401,
        'La sesión fue revocada o la cuenta está inactiva.',
        'TOKEN_REVOKED',
      );
    }

    const { valid: currentMatches } = await verifyPassword(password_actual, found.passwordHash);
    if (!currentMatches) {
      throw new AppError(401, 'La contraseña actual es incorrecta.', 'INVALID_CURRENT_PASSWORD');
    }

    const newPasswordHash = await hashPassword(password_nueva);
    const { tokenVersion } = await store.updateOwnPassword(c.env, {
      userId: found.id,
      newPasswordHash,
      ipOrigen: clientIp,
    });

    // Borrar clave user_tv:<userId> en AGRO_KV para revocar sesiones activas previas de inmediato
    await invalidateUserSessionCache(c.env, found.id);

    const refreshedUser: AuthUser = {
      id: found.id,
      username: found.username,
      nombre_completo: found.nombreCompleto,
      rol: found.rol,
      token_version: tokenVersion,
    };

    const accessToken = await signAccessToken(refreshedUser, c.env);

    return c.json({
      mensaje: 'Contraseña actualizada exitosamente.',
      access_token: accessToken,
      token_type: 'Bearer',
    });
  };

  router.patch('/cambiar-password', authMiddleware, cambiarPasswordHandler);
  router.post('/cambiar-password', authMiddleware, cambiarPasswordHandler);

  return router;
}

export const authRoutes = createAuthRoutes();
