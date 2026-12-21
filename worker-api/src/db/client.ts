import { Pool } from '@neondatabase/serverless';
import { drizzle, type NeonDatabase } from 'drizzle-orm/neon-serverless';
import * as schema from './schema';
import type { EnvBindings } from '../types/env';

export type DbClient = NeonDatabase<typeof schema>;
export type DbTransaction = Parameters<Parameters<DbClient['transaction']>[0]>[0];

/**
 * Obtiene la cadena de conexión efectiva:
 * 1) Cloudflare Hyperdrive en Staging/Producción (pooling global en milisegundos).
 * 2) DATABASE_URL (Neon pooler) en desarrollo local (`wrangler dev`).
 */
export function resolveConnectionString(env: EnvBindings): string {
  const conn = env.HYPERDRIVE?.connectionString ?? env.DATABASE_URL;
  if (!conn) {
    throw new Error('FATAL: Neither HYPERDRIVE nor DATABASE_URL is configured.');
  }
  return conn;
}

/**
 * Crea un cliente Drizzle con soporte completo para transacciones (`db.transaction`)
 * y bloqueos pesimistas (`FOR UPDATE`) en Cloudflare Workers.
 * Importante: llamar `close()` al terminar el request (o usar `withDb`).
 */
export function createDb(env: EnvBindings): { db: DbClient; pool: Pool } {
  const pool = new Pool({ connectionString: resolveConnectionString(env) });
  const db = drizzle(pool, { schema });
  return { db, pool };
}

export async function withDb<T>(
  env: EnvBindings,
  fn: (db: DbClient) => Promise<T>,
): Promise<T> {
  const { db, pool } = createDb(env);
  try {
    return await fn(db);
  } finally {
    await pool.end();
  }
}
