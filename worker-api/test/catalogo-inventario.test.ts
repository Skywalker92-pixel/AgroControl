import { describe, it, expect, beforeEach } from 'vitest';
import { createApp } from '../src/index';
import { cacheUserSession, signAccessToken } from '../src/middleware/auth';
import {
  asignarPrecioSchema,
  crearCategoriaSchema,
  crearPresentacionBodySchema,
  crearProductoSchema,
} from '../src/routes/catalogo';
import {
  CONFIG_EMPRESA_KV_KEY,
  actualizarConfiguracionEmpresaSchema,
} from '../src/routes/configuracion';
import {
  registrarAjusteSchema,
  registrarIngresoSchema,
  registrarTrasladoSchema,
} from '../src/routes/inventario';
import { consultarKardexQuerySchema } from '../src/routes/kardex';
import { ROLES, type AuthUser, type EnvBindings } from '../src/types/env';

function createMockKv() {
  const store = new Map<string, string>();
  const kv = {
    async get<T = string>(key: string, type?: string): Promise<T | string | null> {
      const val = store.get(key);
      if (val === undefined) return null;
      if (type === 'json') return JSON.parse(val) as T;
      return val;
    },
    async put(key: string, value: string): Promise<void> {
      store.set(key, value);
    },
    async delete(key: string): Promise<void> {
      store.delete(key);
    },
  } as unknown as KVNamespace;

  return { kv, store };
}

const SEED_CAT_ID = 'b0000000-0000-0000-0000-000000000001';
const SEED_PROD_ID = 'c0000000-0000-0000-0000-000000000001';
const SEED_ALM_1 = 'a0000000-0000-0000-0000-000000000001';
const SEED_ALM_2 = 'a0000000-0000-0000-0000-000000000002';

const ownerUser: AuthUser = {
  id: 'e0000000-0000-0000-0000-000000000001',
  username: 'alipio.admin',
  nombre_completo: 'Sr. Alipio',
  rol: ROLES.ADMINISTRADOR_PROPIETARIO,
  token_version: 1,
};

const secAdminUser: AuthUser = {
  id: 'e0000000-0000-0000-0000-000000000002',
  username: 'esposa.admin',
  nombre_completo: 'Admin Secundario',
  rol: ROLES.ADMINISTRADOR_SECUNDARIO,
  token_version: 1,
};

const operadorUser: AuthUser = {
  id: 'e0000000-0000-0000-0000-000000000003',
  username: 'almacen1',
  nombre_completo: 'Operador Almacén',
  rol: ROLES.OPERADOR_ALMACEN,
  token_version: 1,
};

const vendedorUser: AuthUser = {
  id: 'e0000000-0000-0000-0000-000000000004',
  username: 'vendedor1',
  nombre_completo: 'Vendedor Ruta',
  rol: ROLES.VENDEDOR,
  token_version: 1,
};

describe('Bloque 2 (Dev 1) — Catálogo, Inventario, Kárdex y Configuración', () => {
  let env: EnvBindings;
  let kvStore: Map<string, string>;
  let ownerToken: string;
  let secAdminToken: string;
  let operadorToken: string;
  let vendedorToken: string;

  beforeEach(async () => {
    const { kv, store } = createMockKv();
    kvStore = store;
    env = {
      JWT_SECRET: 'test_secret_agrocontrol_cloudflare_2026_32chars',
      NODE_ENV: 'test',
      AGRO_KV: kv,
    };

    await cacheUserSession(env, ownerUser, true);
    await cacheUserSession(env, secAdminUser, true);
    await cacheUserSession(env, operadorUser, true);
    await cacheUserSession(env, vendedorUser, true);

    ownerToken = await signAccessToken(ownerUser, env);
    secAdminToken = await signAccessToken(secAdminUser, env);
    operadorToken = await signAccessToken(operadorUser, env);
    vendedorToken = await signAccessToken(vendedorUser, env);
  });

  describe('1. Validaciones Zod con uuidCustomSchema en Catálogo, Inventario y Configuración', () => {
    it('acepta UUIDs sintéticos del seed y rechaza UUIDs malformados o unidades base inválidas', () => {
      expect(
        crearCategoriaSchema.safeParse({ codigo: ' fert-01 ', nombre: 'Fertilizantes' }).success,
      ).toBe(true);

      expect(
        crearProductoSchema.safeParse({
          codigo_interno: 'UREA-50',
          nombre: 'Urea Agrícola 46% 50kg',
          categoria_id: SEED_CAT_ID,
          unidad_base: 'SACO',
          stock_minimo: 15,
        }).success,
      ).toBe(true);

      expect(
        crearProductoSchema.safeParse({
          codigo_interno: 'UREA-50',
          nombre: 'Urea',
          categoria_id: 'no-es-uuid',
          unidad_base: 'galon_inexistente',
        }).success,
      ).toBe(false);

      expect(
        crearPresentacionBodySchema.safeParse({ nombre: 'Caja x12', factor: 0 }).success,
      ).toBe(false);

      expect(
        asignarPrecioSchema.safeParse({
          producto_id: SEED_PROD_ID,
          lista_precio_id: SEED_CAT_ID,
          precio: -5,
        }).success,
      ).toBe(false);
    });

    it('valida reglas de negocio en ingreso, ajuste (diferencia != 0 y motivo) y traslado (origen != destino)', () => {
      expect(
        registrarIngresoSchema.safeParse({
          producto_id: SEED_PROD_ID,
          ubicacion_id: SEED_ALM_1,
          cantidad_base: 50,
          costo_unitario: 92.5,
        }).success,
      ).toBe(true);

      expect(
        registrarAjusteSchema.safeParse({
          producto_id: SEED_PROD_ID,
          ubicacion_id: SEED_ALM_1,
          diferencia_base: 0,
          motivo: 'Conteo físico',
        }).success,
      ).toBe(false);

      expect(
        registrarTrasladoSchema.safeParse({
          producto_id: SEED_PROD_ID,
          origen_id: SEED_ALM_1,
          destino_id: SEED_ALM_1,
          cantidad_base: 10,
          motivo: 'Mismo almacén inválido',
        }).success,
      ).toBe(false);

      expect(
        registrarTrasladoSchema.safeParse({
          producto_id: SEED_PROD_ID,
          origen_id: SEED_ALM_1,
          destino_id: SEED_ALM_2,
          cantidad_base: 10,
          motivo: 'Reabastecimiento almacén 2',
        }).success,
      ).toBe(true);
    });

    it('valida formato estricto de RUC (11 dígitos) e IGV (0..100) en configuracion_empresa', () => {
      expect(
        actualizarConfiguracionEmpresaSchema.safeParse({
          ruc: '20608945123',
          razon_social: 'AGROCONTROL S.A.C.',
          igv_porcentaje: 18,
        }).success,
      ).toBe(true);

      expect(
        actualizarConfiguracionEmpresaSchema.safeParse({
          ruc: '10456789',
          razon_social: 'RUC Corto',
        }).success,
      ).toBe(false);
    });
  });

  describe('2. Seguridad HTTP y RBAC estricto en Kárdex, Catálogo, Inventario y Configuración', () => {
    it('rechaza peticiones sin token JWT con 401 en todas las rutas nuevas', async () => {
      const app = createApp();
      expect((await app.request('/api/kardex', {}, env)).status).toBe(401);
      expect((await app.request('/api/inventario/stock', {}, env)).status).toBe(401);
      expect((await app.request('/api/productos', {}, env)).status).toBe(401);
      expect((await app.request('/api/catalogo/categorias', {}, env)).status).toBe(401);
      expect((await app.request('/api/configuracion/empresa', {}, env)).status).toBe(401);
    });

    it('bloquea con 403 a VENDEDOR en GET /api/kardex, /api/kardex/conciliacion y escrituras de inventario/catálogo', async () => {
      const app = createApp();

      const kardexRes = await app.request(
        '/api/kardex',
        { headers: { Authorization: `Bearer ${vendedorToken}` } },
        env,
      );
      expect(kardexRes.status).toBe(403);

      const concRes = await app.request(
        `/api/kardex/conciliacion?producto_id=${SEED_PROD_ID}&ubicacion_id=${SEED_ALM_1}`,
        { headers: { Authorization: `Bearer ${vendedorToken}` } },
        env,
      );
      expect(concRes.status).toBe(403);

      const prodPostRes = await app.request(
        '/api/productos',
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${vendedorToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            codigo_interno: 'PROD-X',
            nombre: 'No permitido',
            categoria_id: SEED_CAT_ID,
            unidad_base: 'litro',
          }),
        },
        env,
      );
      expect(prodPostRes.status).toBe(403);

      const ingresoRes = await app.request(
        '/api/inventario/ingreso',
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${vendedorToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            producto_id: SEED_PROD_ID,
            ubicacion_id: SEED_ALM_1,
            cantidad_base: 10,
          }),
        },
        env,
      );
      expect(ingresoRes.status).toBe(403);

      // Operador tampoco puede asignar precios (solo Admins -> 403)
      const operadorPrecioRes = await app.request(
        '/api/catalogo/precios/asignar',
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${operadorToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            producto_id: SEED_PROD_ID,
            lista_precio_id: SEED_CAT_ID,
            precio: 45,
          }),
        },
        env,
      );
      expect(operadorPrecioRes.status).toBe(403);
    });

    it('bloquea con 403 a no-Propietario (ADMINISTRADOR_SECUNDARIO, OPERADOR, VENDEDOR) en PUT /api/configuracion/empresa y sirve caché desde AGRO_KV', async () => {
      const app = createApp();

      for (const token of [secAdminToken, operadorToken, vendedorToken]) {
        const res = await app.request(
          '/api/configuracion/empresa',
          {
            method: 'PUT',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              ruc: '20608945123',
              razon_social: 'Intento No Propietario',
            }),
          },
          env,
        );
        expect(res.status).toBe(403);
      }

      // Si AGRO_KV tiene cacheada la configuración, GET /api/configuracion/empresa la sirve directo en el borde
      kvStore.set(
        CONFIG_EMPRESA_KV_KEY,
        JSON.stringify({
          id: 1,
          ruc: '20608945123',
          razon_social: 'DISTRIBUIDORA SR. ALIPIO S.A.C.',
          moneda_simbolo: 'S/',
          igv_porcentaje: 18,
        }),
      );

      const getCached = await app.request(
        '/api/configuracion/empresa',
        { headers: { Authorization: `Bearer ${vendedorToken}` } },
        env,
      );
      expect(getCached.status).toBe(200);
      const cachedBody = (await getCached.json()) as { razon_social: string };
      expect(cachedBody.razon_social).toBe('DISTRIBUIDORA SR. ALIPIO S.A.C.');

      // Y el propietario sí pasa el filtro RBAC (valida payload Zod antes de ir a BD)
      const ownerInvalidRuc = await app.request(
        '/api/configuracion/empresa',
        {
          method: 'PUT',
          headers: {
            Authorization: `Bearer ${ownerToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            ruc: '123',
            razon_social: 'RUC Inválido',
          }),
        },
        env,
      );
      expect(ownerInvalidRuc.status).toBe(400);
    });
  });

  describe('Kárdex — Filtro por usuario (RF-056) y validación UUID', () => {
    it('acepta usuario_id con UUID sintético en consultarKardexQuerySchema y rechaza UUID inválido en GET /api/kardex', async () => {
      const parsed = consultarKardexQuerySchema.parse({
        usuario_id: ownerUser.id,
        ubicacion_id: SEED_ALM_1,
      });
      expect(parsed.usuario_id).toBe(ownerUser.id);

      const app = createApp();
      const badRes = await app.request(
        '/api/kardex?usuario_id=no-es-uuid',
        { headers: { Authorization: `Bearer ${ownerToken}` } },
        env,
      );
      expect(badRes.status).toBe(400);
    });
  });
});
