import type { MiddlewareHandler } from 'hono';
import type { AppContext } from '../types/env';

/**
 * Extrae la IP real priorizando la cabecera oficial de Cloudflare (CF-Connecting-IP)
 * para evitar spoofing de X-Forwarded-For en auditoría y logs (RNF-083).
 */
export function extractClientIp(headers: Headers): string {
  const cfIp = headers.get('cf-connecting-ip');
  if (cfIp) return cfIp.trim();

  const xff = headers.get('x-forwarded-for');
  if (xff) return xff.split(',')[0].trim();

  return '127.0.0.1';
}

/**
 * Middleware de Observabilidad para Cloudflare Workers Logs.
 * Emite logs JSON estructurados sin exponer contraseñas ni tokens (RNF-066, RNF-083).
 */
export const loggerMiddleware: MiddlewareHandler<AppContext> = async (c, next) => {
  const start = Date.now();
  const requestId = c.req.header('cf-ray') ?? crypto.randomUUID();
  const clientIp = extractClientIp(c.req.raw.headers);

  c.set('requestId', requestId);
  c.set('clientIp', clientIp);
  c.header('X-Request-Id', requestId);

  await next();

  const duracionMs = Date.now() - start;
  const user = c.get('user');

  const logEntry = {
    level: c.res.status >= 500 ? 'error' : c.res.status >= 400 ? 'warn' : 'info',
    timestamp: new Date().toISOString(),
    requestId,
    method: c.req.method,
    path: c.req.path,
    status: c.res.status,
    duracionMs,
    clientIp,
    usuarioId: user?.id ?? null,
    rol: user?.rol ?? null,
  };

  console.log(JSON.stringify(logEntry));
};
