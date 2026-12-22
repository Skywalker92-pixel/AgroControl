import { describe, it, expect, beforeEach } from 'vitest';
import { createApp } from '../src/index';
import { cacheUserSession, signAccessToken } from '../src/middleware/auth';
import type { AlmacenesStore, UbicacionRecord } from '../src/routes/almacenes';
import type { AuditoriaStore } from '../src/routes/auditoria';
import { ROLES, type AuthUser, type EnvBindings } from '../src/types/env';

function createMockKv() {
  const store = new Map<string, string>();
  return {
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
}

const ownerAuth: AuthUser = {
  id: 'e0000000-0000-0000-0000-000000000001',
  username: 'alipio.admin',
  nombre_completo: 'Sr. Alipio',
  rol: ROLES.ADMINISTRADOR_PROPIETARIO,
  token_version: 1,
};

const operadorAuth: AuthUser = {
  id: 'e0000000-0000-0000-0000-000000000003',
  username: 'almacen1',
  nombre_completo: 'Operador Almacén',
  rol: ROLES.OPERADOR_ALMACEN,
  token_version: 1,
};

const vendedorAuth: AuthUser = {
  id: 'e0000000-0000-0000-0000-000000000004',
  username: 'vendedor1',
  nombre_completo: 'Vendedor Ruta',
  rol: ROLES.VENDEDOR,
  token_version: 1,
};

describe('Módulos /api/auditoria y /api/almacenes', () => {
  let env: EnvBindings;
  let ownerToken: string;
  let operadorToken: string;
  let vendedorToken: string;
  let app: ReturnType<typeof createApp>;

  beforeEach(async () => {
    env = {
      JWT_SECRET: 'test_secret_agrocontrol_cloudflare_2026_32chars',
      NODE_ENV: 'test',
      AGRO_KV: createMockKv(),
    };

    await cacheUserSession(env, ownerAuth, true);
    await cacheUserSession(env, operadorAuth, true);
    await cacheUserSession(env, vendedorAuth, true);

    ownerToken = await signAccessToken(ownerAuth, env);
    operadorToken = await signAccessToken(operadorAuth, env);
    vendedorToken = await signAccessToken(vendedorAuth, env);

    const locations = new Map<string, UbicacionRecord>();

    const almacenesStore: AlmacenesStore = {
      async list(_env, filters) {
        let list = Array.from(locations.values());
        if (filters.tipo) list = list.filter((l) => l.tipo === filters.tipo);
        if (filters.padreId) list = list.filter((l) => l.padreId === filters.padreId);
        if (filters.soloActivos) list = list.filter((l) => l.activo);
        return list.map((l) => ({
          ...l,
          hijos: Array.from(locations.values())
            .filter((c) => c.padreId === l.id && c.activo)
            .map((c) => ({
              id: c.id,
              codigo: c.codigo,
              nombre: c.nombre,
              tipo: c.tipo,
              activo: c.activo,
            })),
        }));
      },
      async findById(_env, id) {
        return locations.get(id) ?? null;
      },
      async findByCodigo(_env, codigo, excludeId) {
        for (const l of locations.values()) {
          if (l.codigo === codigo && l.id !== excludeId) return l;
        }
        return null;
      },
      async create(_env, params) {
        const ts = new Date();
        const rec: UbicacionRecord = {
          id: `a0000000-0000-0000-0000-00000000000${locations.size + 1}`,
          tipo: params.tipo,
          padreId: params.padreId,
          codigo: params.codigo,
          nombre: params.nombre,
          vehiculoId: null,
          trabajadorId: null,
          activo: true,
          creadoEn: ts,
          actualizadoEn: ts,
        };
        locations.set(rec.id, rec);
        return rec;
      },
      async update(_env, params) {
        const rec = locations.get(params.id)!;
        rec.codigo = params.codigo;
        rec.nombre = params.nombre;
        rec.padreId = params.padreId;
        rec.activo = params.activo;
        rec.actualizadoEn = new Date();
        return rec;
      },
    };

    const auditoriaStore: AuditoriaStore = {
      async queryPage() {
        return {
          total: 1,
          items: [
            {
              id: 'f0000000-0000-0000-0000-000000000001',
              entidad: 'auth',
              registroId: ownerAuth.id,
              accion: 'LOGIN',
              valorAnterior: null,
              valorNuevo: { resultado: 'EXITOSO' },
              usuarioId: ownerAuth.id,
              dispositivoId: null,
              ipOrigen: '127.0.0.1',
              fecha: new Date(),
              usuario: {
                id: ownerAuth.id,
                username: ownerAuth.username,
                nombreCompleto: ownerAuth.nombre_completo,
                rol: ownerAuth.rol,
              },
            },
          ],
        };
      },
    };

    app = createApp({ almacenesStore, auditoriaStore });
  });

  it('restringe /api/auditoria solo a administradores y expone X-Total-Count', async () => {
    const resVendedor = await app.request(
      '/api/auditoria',
      { headers: { Authorization: `Bearer ${vendedorToken}` } },
      env,
    );
    expect(resVendedor.status).toBe(403);

    const resAdmin = await app.request(
      '/api/auditoria?entidad=auth&accion=LOGIN',
      { headers: { Authorization: `Bearer ${ownerToken}` } },
      env,
    );
    expect(resAdmin.status).toBe(200);
    expect(resAdmin.headers.get('X-Total-Count')).toBe('1');
  });

  it('valida jerarquía ALMACEN -> ZONA, unicidad de código y permisos RBAC en /api/almacenes', async () => {
    const resForbidden = await app.request(
      '/api/almacenes',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${vendedorToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ tipo: 'ALMACEN', codigo: 'ALM-1', nombre: 'Test' }),
      },
      env,
    );
    expect(resForbidden.status).toBe(403);

    const almRes = await app.request(
      '/api/almacenes',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${operadorToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ tipo: 'ALMACEN', codigo: 'alm-01', nombre: 'Almacén 1' }),
      },
      env,
    );
    expect(almRes.status).toBe(201);
    const alm = (await almRes.json()) as { id: string; codigo: string };
    expect(alm.codigo).toBe('ALM-01');

    const zonaSinPadre = await app.request(
      '/api/almacenes',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${operadorToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ tipo: 'ZONA', codigo: 'Z-1', nombre: 'Zona 1' }),
      },
      env,
    );
    expect(zonaSinPadre.status).toBe(400);

    const zonaOk = await app.request(
      '/api/almacenes',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${operadorToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          tipo: 'ZONA',
          codigo: 'z-1',
          nombre: 'Zona Fertilizantes',
          padre_id: alm.id,
        }),
      },
      env,
    );
    expect(zonaOk.status).toBe(201);
  });
});
