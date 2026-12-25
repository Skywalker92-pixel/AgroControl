import type { EnvBindings } from '../types/env';

export const ALMACENES_CACHE_KEYS = [
  'cache:almacenes:all',
  'cache:almacenes:active',
  'cache:almacenes:tipo:ALMACEN:all',
  'cache:almacenes:tipo:ALMACEN:active',
  'cache:almacenes:tipo:ZONA:all',
  'cache:almacenes:tipo:ZONA:active',
  'cache:almacenes:tipo:BODEGA_MOVIL:all',
  'cache:almacenes:tipo:BODEGA_MOVIL:active',
] as const;

export const CATALOGO_CACHE_KEYS = [
  'cache:catalogo:categorias:all',
  'cache:catalogo:categorias:active',
  'cache:catalogo:listas:all',
  'cache:catalogo:listas:active',
  'cache:catalogo:productos:all',
  'cache:catalogo:productos:active',
] as const;

/**
 * Lee un valor JSON desde Cloudflare KV (AGRO_KV).
 * Falla de forma silenciosa (devuelve null) si KV no está disponible (ej. tests locales).
 */
export async function getKvJson<T>(env: EnvBindings, key: string): Promise<T | null> {
  if (!env.AGRO_KV) return null;
  try {
    const raw = await env.AGRO_KV.get(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

/**
 * Guarda un valor JSON en Cloudflare KV con TTL en segundos (mínimo 60s en KV).
 */
export async function putKvJson(
  env: EnvBindings,
  key: string,
  value: unknown,
  ttlSeconds = 120,
): Promise<void> {
  if (!env.AGRO_KV) return;
  try {
    await env.AGRO_KV.put(key, JSON.stringify(value), {
      expirationTtl: Math.max(60, Math.round(ttlSeconds)),
    });
  } catch {
    // Nunca interrumpir la respuesta HTTP por un error de caché
  }
}

/**
 * Invalida en paralelo un conjunto de claves en AGRO_KV.
 */
export async function invalidateKvKeys(
  env: EnvBindings,
  keys: readonly string[],
): Promise<void> {
  if (!env.AGRO_KV || keys.length === 0) return;
  await Promise.allSettled(keys.map((k) => env.AGRO_KV!.delete(k)));
}

export async function invalidateAlmacenesCache(env: EnvBindings): Promise<void> {
  await invalidateKvKeys(env, ALMACENES_CACHE_KEYS);
}

export async function invalidateCatalogoCache(env: EnvBindings): Promise<void> {
  await invalidateKvKeys(env, CATALOGO_CACHE_KEYS);
}
