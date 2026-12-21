import { SignJWT, jwtVerify } from 'jose';
import { eq } from 'drizzle-orm';
import type { MiddlewareHandler } from 'hono';
import { withDb } from '../db/client';
import { usuario } from '../db/schema';
import type { AppContext, AuthUser, EnvBindings, RolUsuario } from '../types/env';
import { AppError } from './error-handler';

function getJwtSecretBytes(env: EnvBindings): Uint8Array {
  const secret = env.JWT_SECRET;
  if (!secret || secret.length < 16) {
    throw new AppError(500, 'Configuración de seguridad JWT inválida.', 'JWT_CONFIG_ERROR');
  }
  if (
    env.NODE_ENV === 'production' &&
    (secret.includes('super_seguro_jwt_secret') || secret.includes('agrocontrol_secret_pass'))
  ) {
    throw new AppError(500, 'Secreto JWT de prueba no permitido en producción.', 'JWT_WEAK_SECRET');
  }
  return new TextEncoder().encode(secret);
}

export async function signAccessToken(user: AuthUser, env: EnvBindings): Promise<string> {
  const expiresIn = env.JWT_EXPIRES_IN ?? '8h';
  return new SignJWT({
    username: user.username,
    nombre_completo: user.nombre_completo,
    rol: user.rol,
    tv: user.token_version,
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(user.id)
    .setIssuedAt()
    .setExpirationTime(expiresIn)
    .sign(getJwtSecretBytes(env));
}

/**
 * Middleware de autenticación JWT con verificación de revocación (token_version)
 * y estado activo del usuario (RF-002, RF-003, RNF-010).
 */
export const authMiddleware: MiddlewareHandler<AppContext> = async (c, next) => {
  const authHeader = c.req.header('authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    throw new AppError(401, 'Token de autenticación requerido.', 'UNAUTHORIZED');
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    throw new AppError(401, 'Token de autenticación vacío.', 'UNAUTHORIZED');
  }

  let sub: string;
  let tokenVersion: number;

  try {
    const { payload } = await jwtVerify(token, getJwtSecretBytes(c.env), {
      algorithms: ['HS256'],
    });
    if (!payload.sub || typeof payload.tv !== 'number') {
      throw new Error('Malformed JWT payload');
    }
    sub = payload.sub;
    tokenVersion = payload.tv;
  } catch {
    throw new AppError(401, 'Sesión inválida o expirada. Inicie sesión nuevamente.', 'TOKEN_EXPIRED');
  }

  // Verificar estado activo y token_version contra KV (si disponible) o Neon
  const kvKey = `user_tv:${sub}`;
  let dbUser: AuthUser | null = null;

  if (c.env.AGRO_KV) {
    const cached = await c.env.AGRO_KV.get<{ activo: boolean; tv: number; user: AuthUser }>(
      kvKey,
      'json',
    );
    if (cached) {
      if (!cached.activo || cached.tv !== tokenVersion) {
        throw new AppError(401, 'La sesión fue revocada o la cuenta está inactiva.', 'TOKEN_REVOKED');
      }
      dbUser = cached.user;
    }
  }

  if (!dbUser) {
    const found = await withDb(c.env, async (db) => {
      const rows = await db
        .select({
          id: usuario.id,
          username: usuario.username,
          nombreCompleto: usuario.nombreCompleto,
          rol: usuario.rol,
          tokenVersion: usuario.tokenVersion,
          activo: usuario.activo,
        })
        .from(usuario)
        .where(eq(usuario.id, sub))
        .limit(1);
      return rows[0] ?? null;
    });

    if (!found || !found.activo || found.tokenVersion !== tokenVersion) {
      throw new AppError(401, 'La sesión fue revocada o la cuenta está inactiva.', 'TOKEN_REVOKED');
    }

    dbUser = {
      id: found.id,
      username: found.username,
      nombre_completo: found.nombreCompleto,
      rol: found.rol as RolUsuario,
      token_version: found.tokenVersion,
    };

    if (c.env.AGRO_KV) {
      await c.env.AGRO_KV.put(
        kvKey,
        JSON.stringify({ activo: true, tv: found.tokenVersion, user: dbUser }),
        { expirationTtl: 300 },
      );
    }
  }

  c.set('user', dbUser);
  await next();
};

/**
 * Middleware RBAC estricto (RF-008, RNF-005).
 */
export function requireRoles(...allowedRoles: RolUsuario[]): MiddlewareHandler<AppContext> {
  return async (c, next) => {
    const user = c.get('user');
    if (!user) {
      throw new AppError(401, 'No autenticado.', 'UNAUTHORIZED');
    }
    if (!allowedRoles.includes(user.rol)) {
      throw new AppError(
        403,
        'No tiene permisos suficientes para realizar esta operación.',
        'FORBIDDEN',
      );
    }
    await next();
  };
}
