import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { secureHeaders } from 'hono/secure-headers';
import { sql } from 'drizzle-orm';
import { withDb } from './db/client';
import { loggerMiddleware } from './middleware/logger';
import { errorHandler } from './middleware/error-handler';
import { clientesRoutes } from './routes/clientes';
import { despachoRoutes } from './routes/despacho';
import { vehiculosRoutes } from './routes/vehiculos';
import { cargasRoutes } from './routes/cargas';
import { liquidacionesRoutes } from './routes/liquidaciones';
import { reportesRoutes } from './routes/reportes';
import { sincronizacionRoutes } from './routes/sincronizacion';
import type { AppContext } from './types/env';

export function createApp() {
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
        if (!origin) return origin;
        return allowedOrigins.includes(origin) ? origin : '';
      },
      allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowHeaders: ['Content-Type', 'Authorization', 'X-Device-Id', 'X-App-Version'],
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

  // 6. Montaje de verticales:
  // Dev 1: /api/auth, /api/usuarios, /api/auditoria, /api/configuracion, /api/almacenes, /api/catalogo, /api/inventario, /api/kardex
  // Dev 2: /api/sync, /api/dispositivos
  // Dev 3: /api/clientes, /api/despacho, /api/distribucion, /api/reportes
  app.route('/api/clientes', clientesRoutes);
  app.route('/api/despacho/proformas', despachoRoutes);
  app.route('/api/distribucion/vehiculos', vehiculosRoutes);
  app.route('/api/distribucion', cargasRoutes);
  app.route('/api/distribucion', liquidacionesRoutes);
  app.route('/api/reportes', reportesRoutes);
  app.route('/api/sync', sincronizacionRoutes);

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
