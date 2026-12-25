import { describe, expect, it } from 'vitest';
import {
  ALMACENES_CACHE_KEYS,
  CATALOGO_CACHE_KEYS,
  getKvJson,
  invalidateAlmacenesCache,
  invalidateCatalogoCache,
  putKvJson,
} from '../src/lib/kv-cache';
import type { EnvBindings } from '../src/types/env';

function createMockKv() {
  const store = new Map<string, string>();
  return {
    store,
    kv: {
      get: async (k: string) => store.get(k) ?? null,
      put: async (k: string, v: string) => {
        store.set(k, v);
      },
      delete: async (k: string) => {
        store.delete(k);
      },
    } as unknown as KVNamespace,
  };
}

describe('KV Edge Cache (AGRO_KV)', () => {
  it('almacena, recupera e invalida claves de almacenes correctamente', async () => {
    const { kv, store } = createMockKv();
    const env = { AGRO_KV: kv } as EnvBindings;

    expect(await getKvJson(env, 'cache:almacenes:all')).toBeNull();

    await putKvJson(env, 'cache:almacenes:all', [{ codigo: 'ALM-CENTRAL' }], 120);
    expect(await getKvJson(env, 'cache:almacenes:all')).toEqual([{ codigo: 'ALM-CENTRAL' }]);

    await invalidateAlmacenesCache(env);
    for (const k of ALMACENES_CACHE_KEYS) {
      expect(store.has(k)).toBe(false);
    }
  });

  it('invalida todas las claves de catálogo al ocurrir una escritura', async () => {
    const { kv, store } = createMockKv();
    const env = { AGRO_KV: kv } as EnvBindings;

    for (const k of CATALOGO_CACHE_KEYS) {
      await putKvJson(env, k, { ok: true }, 90);
    }
    expect(store.size).toBe(CATALOGO_CACHE_KEYS.length);

    await invalidateCatalogoCache(env);
    expect(store.size).toBe(0);
  });

  it('falla de forma segura cuando AGRO_KV no está configurado', async () => {
    const env = {} as EnvBindings;
    expect(await getKvJson(env, 'cache:almacenes:all')).toBeNull();
    await expect(putKvJson(env, 'cache:almacenes:all', [])).resolves.toBeUndefined();
    await expect(invalidateAlmacenesCache(env)).resolves.toBeUndefined();
  });
});
