import { Hono, type Context } from 'hono';
import * as bcrypt from 'bcryptjs';
import {
  authMiddleware,
  cacheUserSession,
  invalidateUserSessionCache,
  signAccessToken,
} from '../../middleware/auth';
import { AppError } from '../../middleware/error-handler';
import { parseJsonBody } from '../../middleware/validate';
import type { AppContext, AuthUser, EnvBindings } from '../../types/env';
import {
  ANONYMOUS_AUDIT_UUID,
  drizzleAuthRepository,
  type AuthRepository,
} from './auth.repository';
import { cambiarPasswordPropioSchema, loginSchema } from './auth.schemas';

const LOGIN_WINDOW_MS = 60_000;
const DEFAULT_MAX_LOGIN_ATTEMPTS = 5;

const localLoginAttempts = new Map<string, { count: number; resetAt: number }>();

export function resetLocalLoginRateLimiter(): void {
  localLoginAttempts.clear();
}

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

export function createAuthRoutes(repo: AuthRepository = drizzleAuthRepository) {
  const router = new Hono<AppContext>();

  /**
   * POST /api/auth/login
   * Inicio de sesión con rate-limiting anti-fuerza bruta (OBS-SEC-06) y auditoría (RF-001).
   */
  router.post('/login', async (c) => {
    const clientIp = c.get('clientIp') ?? '127.0.0.1';
    await enforceLoginRateLimit(c.env, clientIp);

    const { username, password } = await parseJsonBody(c, loginSchema);
    const found = await repo.findByUsername(c.env, username);

    if (!found) {
      await repo.recordLoginAudit(c.env, {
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
      await repo.recordLoginAudit(c.env, {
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
      throw new AppError(
        401,
        'La cuenta de usuario se encuentra deshabilitada.',
        'ACCOUNT_DISABLED',
      );
    }

    const passwordValid = await bcrypt.compare(password, found.passwordHash);
    if (!passwordValid) {
      await repo.recordLoginAudit(c.env, {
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

    await repo.recordLoginAudit(c.env, {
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

  /**
   * GET /api/auth/perfil
   * Devuelve el perfil actualizado del usuario autenticado.
   */
  router.get('/perfil', authMiddleware, async (c) => {
    const sessionUser = c.get('user')!;
    const found = await repo.findById(c.env, sessionUser.id);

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

  /**
   * PATCH (y POST) /api/auth/cambiar-password
   * Cambio de contraseña propio: verifica contraseña actual, incrementa token_version,
   * purga sesión previa en AGRO_KV, registra CAMBIO_PASSWORD en auditoría y emite nuevo JWT.
   */
  const cambiarPasswordHandler = async (c: Context<AppContext>) => {
    const sessionUser = c.get('user')!;
    const clientIp = c.get('clientIp') ?? '127.0.0.1';
    const { password_actual, password_nueva } = await parseJsonBody(
      c,
      cambiarPasswordPropioSchema,
    );

    const found = await repo.findById(c.env, sessionUser.id);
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
    const { tokenVersion } = await repo.updateOwnPassword(c.env, {
      userId: found.id,
      newPasswordHash,
      ipOrigen: clientIp,
    });

    await invalidateUserSessionCache(c.env, found.id);

    const refreshedUser: AuthUser = {
      id: found.id,
      username: found.username,
      nombre_completo: found.nombreCompleto,
      rol: found.rol,
      token_version: tokenVersion,
    };

    const accessToken = await signAccessToken(refreshedUser, c.env);
    await cacheUserSession(c.env, refreshedUser, true);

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
