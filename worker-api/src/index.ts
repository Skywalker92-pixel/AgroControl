import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { secureHeaders } from 'hono/secure-headers';
import { sql } from 'drizzle-orm';
import { withDb } from './db/client';
import { loggerMiddleware } from './middleware/logger';
import { errorHandler } from './middleware/error-handler';
import { createAlmacenesRoutes } from './modules/almacenes/almacenes.routes';
import type { AlmacenesRepository } from './modules/almacenes/almacenes.repository';
import { createAuditoriaRoutes } from './modules/auditoria/auditoria.routes';
import type { AuditoriaRepository } from './modules/auditoria/auditoria.repository';
import { createAuthRoutes } from './modules/auth/auth.routes';
import type { AuthRepository } from './modules/auth/auth.repository';
import { createUsuariosRoutes } from './modules/usuarios/usuarios.routes';
import type { UsuariosRepository } from './modules/usuarios/usuarios.repository';
import type { AppContext } from './types/env';

export interface AppDependencies {
  authRepository?: AuthRepository;
  usuariosRepository?: UsuariosRepository;
  auditoriaRepository?: AuditoriaRepository;
  almacenesRepository?: AlmacenesRepository;
}

export function createApp(deps: AppDependencies = {}) {
  const app = new Hono<AppContext>();

  // 1. Cabeceras de seguridad HTTP (Hono 5 parcheado)
  app.use('*', secureHeaders());

  // 2. Observabilidad JSON estructurada + CF-Connecting-IP (RNF-083)
  app.use('*', loggerMiddleware);

  // 3. CORS estricto por lista blanca (RNF-013)
  app.use('/api/*', async (c, next) => {
    const rawOrigins = c.env.CORS_ORIGINS ?? '';
    const isProd = c.env.NODE_ENV === 'production';
    const envOrigins = rawOrigins
      .split(',')
      .map((o) => o.trim())
      .filter(Boolean);

    const allowedOrigins = isProd
      ? envOrigins
      : Array.from(
          new Set([
            'http://localhost:5173',
            'http://127.0.0.1:5173',
            'http://localhost:8787',
            ...envOrigins,
          ]),
        );

    const corsHandler = cors({
      origin: (origin) => {
        if (!origin) return null;
        return allowedOrigins.includes(origin) ? origin : null;
      },
      allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowHeaders: ['Content-Type', 'Authorization', 'X-Device-Id', 'X-App-Version'],
      exposeHeaders: ['X-Request-Id'],
      credentials: true,
    });

    return corsHandler(c, next);
  });

  // 4. Manejador global de errores seguro (RNF-012)
  app.onError(errorHandler);

  // 5. Healthcheck real (verifica conectividad a Neon/Hyperdrive)
  app.get('/api/health', async (c) => {
    const hasDb = Boolean(c.env.HYPERDRIVE?.connectionString ?? c.env.DATABASE_URL);
    if (!hasDb) {
      return c.json(
        {
          status: 'degraded',
          service: 'agrocontrol-worker-api',
          database: 'unconfigured',
          timestamp: new Date().toISOString(),
        },
        503,
      );
    }

    try {
      const start = Date.now();
      await withDb(c.env, async (db) => {
        await db.execute(sql`SELECT 1`);
      });
      return c.json({
        status: 'ok',
        service: 'agrocontrol-worker-api',
        database: 'connected',
        dbLatencyMs: Date.now() - start,
        timestamp: new Date().toISOString(),
      });
    } catch {
      return c.json(
        {
          status: 'error',
          service: 'agrocontrol-worker-api',
          database: 'unreachable',
          timestamp: new Date().toISOString(),
        },
        503,
      );
    }
  });

  // 6. Montaje de verticales (Días 2–4):
  // Dev 1 (Entregable Día 2): /api/auth, /api/usuarios, /api/auditoria, /api/almacenes
  app.route('/api/auth', createAuthRoutes(deps.authRepository));
  app.route('/api/usuarios', createUsuariosRoutes(deps.usuariosRepository));
  app.route('/api/auditoria', createAuditoriaRoutes(deps.auditoriaRepository));
  app.route('/api/almacenes', createAlmacenesRoutes(deps.almacenesRepository));
  // Dev 1 (Día 3–4): /api/configuracion, /api/categorias, /api/productos, /api/listas-precio, /api/precios, /api/stock, /api/inventario, /api/kardex
  // Dev 2: /api/sync, /api/dispositivos
  // Dev 3: /api/clientes, /api/despacho, /api/distribucion, /api/reportes

  app.notFound((c) =>
    c.json(
      {
        statusCode: 404,
        code: 'NOT_FOUND',
        message: `Ruta no encontrada: ${c.req.method} ${c.req.path}`,
        requestId: c.get('requestId') ?? 'unknown',
      },
      404,
    ),
  );

  return app;
}

const app = createApp();
export default app;
