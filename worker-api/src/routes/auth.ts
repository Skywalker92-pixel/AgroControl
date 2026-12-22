import { Hono, type Context } from 'hono';
import { z } from 'zod';
import * as bcrypt from 'bcryptjs';
import { eq, sql } from 'drizzle-orm';
import { withDb } from '../db/client';
import { usuario } from '../db/schema';
import { registrarAuditoria, type RegistroAuditoriaInput } from '../lib/auditoria';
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

// Hash bcrypt constante para mitigar enumeración por tiempos de respuesta en login fallido
const DUMMY_BCRYPT_HASH = '$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy';

const LOGIN_WINDOW_MS = 60_000;
const DEFAULT_MAX_LOGIN_ATTEMPTS = 5;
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
    .min(1, 'El nombre de usuario es obligatorio.')
    .max(50, 'El nombre de usuario no debe exceder 50 caracteres.'),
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
};

async function enforceLoginRateLimit(env: EnvBindings, clientIp: string): Promise<void> {
  const configuredMax =
    env.LOGIN_RATE_LIMIT_MAX !== undefined
      ? Number.parseInt(env.LOGIN_RATE_LIMIT_MAX, 10)
      : DEFAULT_MAX_LOGIN_ATTEMPTS;

  if (Number.isNaN(configuredMax) || configuredMax <= 0) {
    return;
  }

  const now = Date.now();
  const kvKey = `rl:login:${clientIp}`;

  if (env.AGRO_KV) {
    try {
      const existing = await env.AGRO_KV.get<{ count: number; resetAt: number }>(kvKey, 'json');
      if (existing && existing.resetAt > now) {
        if (existing.count >= configuredMax) {
          throw new AppError(
            429,
            'Demasiados intentos de inicio de sesión. Intente nuevamente en un minuto.',
            'TOO_MANY_REQUESTS',
          );
        }
        const remainingSeconds = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
        await env.AGRO_KV.put(
          kvKey,
          JSON.stringify({ count: existing.count + 1, resetAt: existing.resetAt }),
          { expirationTtl: Math.max(60, remainingSeconds) },
        );
        return;
      }

      await env.AGRO_KV.put(
        kvKey,
        JSON.stringify({ count: 1, resetAt: now + LOGIN_WINDOW_MS }),
        { expirationTtl: 60 },
      );
      return;
    } catch (err) {
      if (err instanceof AppError) throw err;
    }
  }

  const entry = localLoginAttempts.get(clientIp);
  if (!entry || entry.resetAt <= now) {
    localLoginAttempts.set(clientIp, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
    return;
  }

  if (entry.count >= configuredMax) {
    throw new AppError(
      429,
      'Demasiados intentos de inicio de sesión. Intente nuevamente en un minuto.',
      'TOO_MANY_REQUESTS',
    );
  }

  entry.count += 1;
}

export function createAuthRoutes(store: AuthStore = drizzleAuthStore) {
  const router = new Hono<AppContext>();

  // POST /api/auth/login
  router.post('/login', async (c) => {
    const clientIp = c.get('clientIp') ?? '127.0.0.1';
    await enforceLoginRateLimit(c.env, clientIp);

    const { username, password } = await parseJsonBody(c, loginSchema);
    const found = await store.findByUsername(c.env, username);

    // Regla anti-enumeración: usuario inexistente o inactivo devuelve SIEMPRE 'Credenciales inválidas.'
    if (!found) {
      await bcrypt.compare(password, DUMMY_BCRYPT_HASH);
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
      await bcrypt.compare(password, DUMMY_BCRYPT_HASH);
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

    const passwordValid = await bcrypt.compare(password, found.passwordHash);
    if (!passwordValid) {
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

    const authUser: AuthUser = {
      id: found.id,
      username: found.username,
      nombre_completo: found.nombreCompleto,
      rol: found.rol,
      token_version: found.tokenVersion,
    };

    const accessToken = await signAccessToken(authUser, c.env);
    await cacheUserSession(c.env, authUser, true);

    await store.recordLoginAudit(c.env, {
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
    });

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

    const currentMatches = await bcrypt.compare(password_actual, found.passwordHash);
    if (!currentMatches) {
      throw new AppError(401, 'La contraseña actual es incorrecta.', 'INVALID_CURRENT_PASSWORD');
    }

    const newPasswordHash = await bcrypt.hash(password_nueva, 10);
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
