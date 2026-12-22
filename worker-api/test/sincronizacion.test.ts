import { describe, it, expect } from 'vitest';
import { createApp } from '../src/index';
import { signAccessToken } from '../src/middleware/auth';
import {
  actualizarEstadoDispositivoSchema,
  clienteNuevoDatosSchema,
  compararVersionesSemver,
  listarDispositivosQuerySchema,
  registrarDispositivoSchema,
  resolverOperacionObservadaSchema,
  sincronizacionPullQuerySchema,
  sincronizacionPushSchema,
  validarDocumentoClienteMovil,
} from '../src/routes/sincronizacion';
import { ROLES, type AuthUser, type EnvBindings } from '../src/types/env';

function createMockKv(user: AuthUser): KVNamespace {
  const store = new Map<string, string>();
  store.set(
    `user_tv:${user.id}`,
    JSON.stringify({ activo: true, tv: user.token_version, user }),
  );
  return {
    get: async (key: string, type?: string) => {
      const val = store.get(key) ?? null;
      if (val && type === 'json') return JSON.parse(val);
      return val;
    },
    put: async (key: string, val: string) => {
      store.set(key, val);
    },
  } as unknown as KVNamespace;
}

const baseEnv: EnvBindings = {
  JWT_SECRET: 'test_secret_agrocontrol_cloudflare_2026_32chars',
  NODE_ENV: 'test',
  CORS_ORIGINS: 'http://localhost:5173',
};

const adminUser: AuthUser = {
  id: 'e0000000-0000-0000-0000-000000000001',
  username: 'alipio.admin',
  nombre_completo: 'Sr. Alipio',
  rol: ROLES.ADMINISTRADOR_PROPIETARIO,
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

const VALID_DEVICE_ID = 'd0000000-0000-0000-0000-000000000001';
const VALID_WORKER_ID = 'e0000000-0000-0000-0000-000000000004';

describe('Validación de esquemas de Sincronización y Dispositivos (Zod 4 + uuidCustomSchema)', () => {
  it('acepta registrarDispositivoSchema válido con UUID seed estándar', () => {
    const parsed = registrarDispositivoSchema.safeParse({
      codigo_dispositivo: 'TERM-ANDRO-1024',
      modelo: 'Samsung Galaxy Tab Active 4',
      sistema_operativo: 'Android 14',
      version_app: '2.0.0',
      trabajador_id: VALID_WORKER_ID,
      activo: true,
      autorizado: false,
    });
    expect(parsed.success).toBe(true);
  });

  it('rechaza codigo_dispositivo con menos de 3 caracteres', () => {
    const parsed = registrarDispositivoSchema.safeParse({
      codigo_dispositivo: 'AB',
    });
    expect(parsed.success).toBe(false);
  });

  it('rechaza trabajador_id con formato UUID inválido', () => {
    const parsed = registrarDispositivoSchema.safeParse({
      codigo_dispositivo: 'TERM-ANDRO-1024',
      trabajador_id: 'uuid-invalido-123',
    });
    expect(parsed.success).toBe(false);
  });

  it('valida actualizarEstadoDispositivoSchema solo con booleanos', () => {
    expect(actualizarEstadoDispositivoSchema.safeParse({ activo: true }).success).toBe(true);
    expect(actualizarEstadoDispositivoSchema.safeParse({ activo: false }).success).toBe(true);
    expect(actualizarEstadoDispositivoSchema.safeParse({ activo: 'true' }).success).toBe(false);
    expect(actualizarEstadoDispositivoSchema.safeParse({}).success).toBe(false);
  });

  it('valida filtros de listarDispositivosQuerySchema', () => {
    expect(listarDispositivosQuerySchema.safeParse({ estado: 'PENDIENTE' }).success).toBe(true);
    expect(listarDispositivosQuerySchema.safeParse({ estado: 'AUTORIZADO' }).success).toBe(true);
    expect(listarDispositivosQuerySchema.safeParse({ estado: 'INACTIVO' }).success).toBe(true);
    expect(listarDispositivosQuerySchema.safeParse({ estado: 'DESCONOCIDO' }).success).toBe(false);
  });

  it('valida parámetros de sincronizacionPullQuerySchema (fechas ISO y UUID)', () => {
    expect(
      sincronizacionPullQuerySchema.safeParse({
        ultima_sincronizacion: '2026-12-21T15:00:00.000Z',
        dispositivo_id: VALID_DEVICE_ID,
      }).success,
    ).toBe(true);

    expect(
      sincronizacionPullQuerySchema.safeParse({
        ultima_sincronizacion: 'no-es-fecha',
      }).success,
    ).toBe(false);

    expect(
      sincronizacionPullQuerySchema.safeParse({
        dispositivo_id: 'no-es-uuid',
      }).success,
    ).toBe(false);
  });

  it('compara versiones semver correctamente para AppVersionGuard', () => {
    expect(compararVersionesSemver('0.9.9', '1.0.0')).toBeLessThan(0);
    expect(compararVersionesSemver('1.0.0', '1.0.0')).toBe(0);
    expect(compararVersionesSemver('1.0.0-rc1', '1.0.0')).toBe(0);
    expect(compararVersionesSemver('2.0.0', '1.0.0')).toBeGreaterThan(0);
  });
});

describe('Seguridad HTTP (Auth 401, RBAC 403 y UUID inválido 400) en /api/sync', () => {
  it('rechaza GET /api/sync/dispositivos sin token JWT con 401', async () => {
    const app = createApp();
    const res = await app.request('/api/sync/dispositivos', {}, baseEnv);
    expect(res.status).toBe(401);
  });

  it('rechaza POST /api/sync/dispositivos/registrar sin token JWT con 401', async () => {
    const app = createApp();
    const res = await app.request(
      '/api/sync/dispositivos/registrar',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ codigo_dispositivo: 'TERM-001' }),
      },
      baseEnv,
    );
    expect(res.status).toBe(401);
  });

  it('rechaza PATCH /api/sync/dispositivos/:id/estado sin token JWT con 401', async () => {
    const app = createApp();
    const res = await app.request(
      `/api/sync/dispositivos/${VALID_DEVICE_ID}/estado`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ activo: false }),
      },
      baseEnv,
    );
    expect(res.status).toBe(401);
  });

  it('rechaza GET /api/sync/pull sin token JWT con 401', async () => {
    const app = createApp();
    const res = await app.request('/api/sync/pull', {}, baseEnv);
    expect(res.status).toBe(401);
  });

  it('impide que VENDEDOR liste dispositivos móviles (403 Forbidden)', async () => {
    const app = createApp();
    const envWithKv: EnvBindings = { ...baseEnv, AGRO_KV: createMockKv(vendedorUser) };
    const token = await signAccessToken(vendedorUser, envWithKv);

    const res = await app.request(
      '/api/sync/dispositivos',
      { headers: { Authorization: `Bearer ${token}` } },
      envWithKv,
    );

    expect(res.status).toBe(403);
  });

  it('impide que OPERADOR_ALMACEN liste o cambie estado de dispositivos (403 Forbidden)', async () => {
    const app = createApp();
    const envWithKv: EnvBindings = { ...baseEnv, AGRO_KV: createMockKv(operadorUser) };
    const token = await signAccessToken(operadorUser, envWithKv);

    const listRes = await app.request(
      '/api/sync/dispositivos',
      { headers: { Authorization: `Bearer ${token}` } },
      envWithKv,
    );
    expect(listRes.status).toBe(403);

    const patchRes = await app.request(
      `/api/sync/dispositivos/${VALID_DEVICE_ID}/estado`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ activo: false }),
      },
      envWithKv,
    );
    expect(patchRes.status).toBe(403);
  });

  it('impide que VENDEDOR cambie estado, autorice o revoque dispositivos (403 Forbidden)', async () => {
    const app = createApp();
    const envWithKv: EnvBindings = { ...baseEnv, AGRO_KV: createMockKv(vendedorUser) };
    const token = await signAccessToken(vendedorUser, envWithKv);

    const estadoRes = await app.request(
      `/api/sync/dispositivos/${VALID_DEVICE_ID}/estado`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ activo: false }),
      },
      envWithKv,
    );
    expect(estadoRes.status).toBe(403);

    const autorizarRes = await app.request(
      `/api/sync/dispositivos/${VALID_DEVICE_ID}/autorizar`,
      {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}` },
      },
      envWithKv,
    );
    expect(autorizarRes.status).toBe(403);

    const revocarRes = await app.request(
      `/api/sync/dispositivos/${VALID_DEVICE_ID}/revocar`,
      {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}` },
      },
      envWithKv,
    );
    expect(revocarRes.status).toBe(403);
  });

  it('rechaza PATCH /api/sync/dispositivos/:id/estado con UUID inválido devolviendo 400 INVALID_UUID', async () => {
    const app = createApp();
    const envWithKv: EnvBindings = { ...baseEnv, AGRO_KV: createMockKv(adminUser) };
    const token = await signAccessToken(adminUser, envWithKv);

    const res = await app.request(
      '/api/sync/dispositivos/no-es-un-uuid/estado',
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ activo: false }),
      },
      envWithKv,
    );

    expect(res.status).toBe(400);
    const body = (await res.json()) as { code: string };
    expect(body.code).toBe('INVALID_UUID');
  });

  it('rechaza PATCH /api/sync/dispositivos/:id/estado si activo no es booleano (400 VALIDATION_ERROR)', async () => {
    const app = createApp();
    const envWithKv: EnvBindings = { ...baseEnv, AGRO_KV: createMockKv(adminUser) };
    const token = await signAccessToken(adminUser, envWithKv);

    const res = await app.request(
      `/api/sync/dispositivos/${VALID_DEVICE_ID}/estado`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ activo: 'invalido' }),
      },
      envWithKv,
    );

    expect(res.status).toBe(400);
    const body = (await res.json()) as { code: string };
    expect(body.code).toBe('VALIDATION_ERROR');
  });

  it('rechaza POST /api/sync/dispositivos/registrar con trabajador_id inválido (400 VALIDATION_ERROR)', async () => {
    const app = createApp();
    const envWithKv: EnvBindings = { ...baseEnv, AGRO_KV: createMockKv(adminUser) };
    const token = await signAccessToken(adminUser, envWithKv);

    const res = await app.request(
      '/api/sync/dispositivos/registrar',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          codigo_dispositivo: 'TERM-ANDRO-9999',
          trabajador_id: 'no-es-uuid',
        }),
      },
      envWithKv,
    );

    expect(res.status).toBe(400);
    const body = (await res.json()) as { code: string };
    expect(body.code).toBe('VALIDATION_ERROR');
  });

  it('rechaza GET /api/sync/pull sin cabecera X-Device-Id devolviendo 400 MISSING_DEVICE_ID', async () => {
    const app = createApp();
    const envWithKv: EnvBindings = { ...baseEnv, AGRO_KV: createMockKv(vendedorUser) };
    const token = await signAccessToken(vendedorUser, envWithKv);

    const res = await app.request(
      '/api/sync/pull',
      {
        headers: {
          Authorization: `Bearer ${token}`,
          'X-App-Version': '1.0.0',
        },
      },
      envWithKv,
    );

    expect(res.status).toBe(400);
    const body = (await res.json()) as { code: string };
    expect(body.code).toBe('MISSING_DEVICE_ID');
  });

  it('rechaza GET /api/sync/pull con X-Device-Id inválido devolviendo 400 INVALID_UUID', async () => {
    const app = createApp();
    const envWithKv: EnvBindings = { ...baseEnv, AGRO_KV: createMockKv(vendedorUser) };
    const token = await signAccessToken(vendedorUser, envWithKv);

    const res = await app.request(
      '/api/sync/pull',
      {
        headers: {
          Authorization: `Bearer ${token}`,
          'X-Device-Id': 'id-no-valido',
          'X-App-Version': '1.0.0',
        },
      },
      envWithKv,
    );

    expect(res.status).toBe(400);
    const body = (await res.json()) as { code: string };
    expect(body.code).toBe('INVALID_UUID');
  });

  it('rechaza GET /api/sync/pull con versión de app obsoleta devolviendo 426 Upgrade Required', async () => {
    const app = createApp();
    const envWithKv: EnvBindings = { ...baseEnv, AGRO_KV: createMockKv(vendedorUser) };
    const token = await signAccessToken(vendedorUser, envWithKv);

    const res = await app.request(
      '/api/sync/pull',
      {
        headers: {
          Authorization: `Bearer ${token}`,
          'X-Device-Id': VALID_DEVICE_ID,
          'X-App-Version': '0.9.5',
        },
      },
      envWithKv,
    );

    expect(res.status).toBe(426);
    const body = (await res.json()) as { code: string; version_minima: string };
    expect(body.code).toBe('UPGRADE_REQUIRED');
    expect(body.version_minima).toBe('1.0.0');
  });

  it('rechaza GET /api/sync/pull con fecha ultima_sincronizacion inválida (400 VALIDATION_ERROR)', async () => {
    const app = createApp();
    const envWithKv: EnvBindings = { ...baseEnv, AGRO_KV: createMockKv(vendedorUser) };
    const token = await signAccessToken(vendedorUser, envWithKv);

    const res = await app.request(
      '/api/sync/pull?ultima_sincronizacion=fecha-invalida',
      {
        headers: {
          Authorization: `Bearer ${token}`,
          'X-Device-Id': VALID_DEVICE_ID,
          'X-App-Version': '1.0.0',
        },
      },
      envWithKv,
    );

    expect(res.status).toBe(400);
    const body = (await res.json()) as { code: string };
    expect(body.code).toBe('VALIDATION_ERROR');
  });
});

describe('Bloque 2: Validación de POST /api/sync/push, CLIENTE_NUEVO y Operaciones Observadas', () => {
  const VALID_OP_ID = 'f0000000-0000-0000-0000-000000000001';
  const VALID_CARGA_ID = 'c0000000-0000-0000-0000-000000000001';
  const VALID_PROD_ID = 'a0000000-0000-0000-0000-000000000001';
  const VALID_CLIENTE_ID = 'b0000000-0000-0000-0000-000000000001';

  it('valida CLIENTE_NUEVO con DNI (8 dígitos) y RUC (11 dígitos) usando uuidCustomSchema', () => {
    expect(validarDocumentoClienteMovil('DNI', '12345678')).toBeNull();
    expect(validarDocumentoClienteMovil('DNI', '1234567')).not.toBeNull();
    expect(validarDocumentoClienteMovil('DNI', '1234567A')).not.toBeNull();

    expect(validarDocumentoClienteMovil('RUC', '20608945123')).toBeNull();
    expect(validarDocumentoClienteMovil('RUC', '2060894512')).not.toBeNull();
    expect(validarDocumentoClienteMovil('RUC', '2060894512X')).not.toBeNull();

    expect(
      clienteNuevoDatosSchema.safeParse({
        cliente_local_id: VALID_CLIENTE_ID,
        tipo_documento: 'DNI',
        numero_documento: '45678912',
        razon_social: 'Fundo Los Olivos',
        lista_precio_id: VALID_CARGA_ID,
      }).success,
    ).toBe(true);

    expect(
      clienteNuevoDatosSchema.safeParse({
        tipo_documento: 'RUC',
        numero_documento: '20608945123',
        razon_social: 'Agrícola del Valle S.A.C.',
      }).success,
    ).toBe(true);

    expect(
      clienteNuevoDatosSchema.safeParse({
        tipo_documento: 'DNI',
        numero_documento: '1234',
        razon_social: 'Documento Corto',
      }).success,
    ).toBe(false);

    expect(
      clienteNuevoDatosSchema.safeParse({
        cliente_local_id: 'no-es-uuid',
        tipo_documento: 'DNI',
        numero_documento: '12345678',
        razon_social: 'Cliente UUID Malo',
      }).success,
    ).toBe(false);
  });

  it('rechaza lote de operaciones con más de 100 elementos en sincronizacionPushSchema', () => {
    const ops101 = Array.from({ length: 101 }, (_, idx) => ({
      id: `f0000000-0000-0000-0000-${String(idx + 1).padStart(12, '0')}`,
      tipo_operacion: 'COBRO' as const,
      fecha_operacion: '2026-12-21T14:00:00.000Z',
      total: 10,
    }));

    const parsed = sincronizacionPushSchema.safeParse({ operaciones: ops101 });
    expect(parsed.success).toBe(false);

    const parsed100 = sincronizacionPushSchema.safeParse({ operaciones: ops101.slice(0, 100) });
    expect(parsed100.success).toBe(true);
  });

  it('rechaza POST /api/sync/push sin token JWT con 401', async () => {
    const app = createApp();
    const res = await app.request(
      '/api/sync/push',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ operaciones: [] }),
      },
      baseEnv,
    );
    expect(res.status).toBe(401);
  });

  it('rechaza POST /api/sync/push con lote > 100 devolviendo 400 VALIDATION_ERROR', async () => {
    const app = createApp();
    const envWithKv: EnvBindings = { ...baseEnv, AGRO_KV: createMockKv(vendedorUser) };
    const token = await signAccessToken(vendedorUser, envWithKv);

    const ops101 = Array.from({ length: 101 }, (_, idx) => ({
      id: `f0000000-0000-0000-0000-${String(idx + 1).padStart(12, '0')}`,
      tipo_operacion: 'COBRO',
      fecha_operacion: '2026-12-21T14:00:00.000Z',
      total: 10,
    }));

    const res = await app.request(
      '/api/sync/push',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'X-Device-Id': VALID_DEVICE_ID,
          'X-App-Version': '1.0.0',
        },
        body: JSON.stringify({ operaciones: ops101 }),
      },
      envWithKv,
    );

    expect(res.status).toBe(400);
    const body = (await res.json()) as { code: string };
    expect(body.code).toBe('VALIDATION_ERROR');
  });

  it('rechaza POST /api/sync/push con UUID inválido en operación o producto (400 VALIDATION_ERROR)', async () => {
    const app = createApp();
    const envWithKv: EnvBindings = { ...baseEnv, AGRO_KV: createMockKv(vendedorUser) };
    const token = await signAccessToken(vendedorUser, envWithKv);

    const res = await app.request(
      '/api/sync/push',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'X-Device-Id': VALID_DEVICE_ID,
          'X-App-Version': '1.0.0',
        },
        body: JSON.stringify({
          operaciones: [
            {
              id: 'uuid-invalido',
              tipo_operacion: 'VENTA',
              carga_distribucion_id: VALID_CARGA_ID,
              cliente_id: VALID_CLIENTE_ID,
              fecha_operacion: '2026-12-21T14:00:00.000Z',
              total: 50,
              detalles: [
                {
                  producto_id: VALID_PROD_ID,
                  cantidad: 2,
                  precio_unitario: 25,
                },
              ],
            },
          ],
        }),
      },
      envWithKv,
    );

    expect(res.status).toBe(400);
    const body = (await res.json()) as { code: string };
    expect(body.code).toBe('VALIDATION_ERROR');
  });

  it('rechaza POST /api/sync/push con versión de app obsoleta (426 UPGRADE_REQUIRED)', async () => {
    const app = createApp();
    const envWithKv: EnvBindings = { ...baseEnv, AGRO_KV: createMockKv(vendedorUser) };
    const token = await signAccessToken(vendedorUser, envWithKv);

    const res = await app.request(
      '/api/sync/push',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'X-Device-Id': VALID_DEVICE_ID,
          'X-App-Version': '0.9.0',
        },
        body: JSON.stringify({ operaciones: [] }),
      },
      envWithKv,
    );

    expect(res.status).toBe(426);
    const body = (await res.json()) as { code: string };
    expect(body.code).toBe('UPGRADE_REQUIRED');
  });

  it('valida resolverOperacionObservadaSchema con nota mínima y UUID de almacén', () => {
    expect(
      resolverOperacionObservadaSchema.safeParse({
        accion: 'APROBAR',
        nota_resolucion: 'Venta verificada con el cliente',
        almacen_regularizacion_id: VALID_CARGA_ID,
      }).success,
    ).toBe(true);

    expect(
      resolverOperacionObservadaSchema.safeParse({
        accion: 'RECHAZAR',
        nota_resolucion: 'abc',
      }).success,
    ).toBe(false);

    expect(
      resolverOperacionObservadaSchema.safeParse({
        accion: 'APROBAR',
        nota_resolucion: 'Justificación válida',
        almacen_regularizacion_id: 'almacen-invalido',
      }).success,
    ).toBe(false);
  });

  it('impide que VENDEDOR consulte o resuelva operaciones observadas (403 Forbidden)', async () => {
    const app = createApp();
    const envWithKv: EnvBindings = { ...baseEnv, AGRO_KV: createMockKv(vendedorUser) };
    const token = await signAccessToken(vendedorUser, envWithKv);

    const listRes = await app.request(
      '/api/sync/operaciones-observadas',
      { headers: { Authorization: `Bearer ${token}` } },
      envWithKv,
    );
    expect(listRes.status).toBe(403);

    const resolveRes = await app.request(
      `/api/sync/operaciones-observadas/${VALID_OP_ID}/resolver`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          accion: 'RECHAZAR',
          nota_resolucion: 'Intento no autorizado de vendedor',
        }),
      },
      envWithKv,
    );
    expect(resolveRes.status).toBe(403);
  });

  it('impide que OPERADOR_ALMACEN resuelva operaciones observadas (403 Forbidden)', async () => {
    const app = createApp();
    const envWithKv: EnvBindings = { ...baseEnv, AGRO_KV: createMockKv(operadorUser) };
    const token = await signAccessToken(operadorUser, envWithKv);

    const resolveRes = await app.request(
      `/api/sync/operaciones-observadas/${VALID_OP_ID}/resolver`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          accion: 'APROBAR',
          nota_resolucion: 'Intento no autorizado de operador',
        }),
      },
      envWithKv,
    );
    expect(resolveRes.status).toBe(403);
  });

  it('rechaza PATCH /api/sync/operaciones-observadas/:id/resolver con UUID inválido (400 INVALID_UUID)', async () => {
    const app = createApp();
    const envWithKv: EnvBindings = { ...baseEnv, AGRO_KV: createMockKv(adminUser) };
    const token = await signAccessToken(adminUser, envWithKv);

    const res = await app.request(
      '/api/sync/operaciones-observadas/no-es-uuid/resolver',
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          accion: 'RECHAZAR',
          nota_resolucion: 'Justificación válida de rechazo',
        }),
      },
      envWithKv,
    );

    expect(res.status).toBe(400);
    const body = (await res.json()) as { code: string };
    expect(body.code).toBe('INVALID_UUID');
  });

  it('rechaza GET /api/sync/operaciones-observadas/:id con UUID inválido (400 INVALID_UUID)', async () => {
    const app = createApp();
    const envWithKv: EnvBindings = { ...baseEnv, AGRO_KV: createMockKv(adminUser) };
    const token = await signAccessToken(adminUser, envWithKv);

    const res = await app.request(
      '/api/sync/operaciones-observadas/no-es-uuid',
      { headers: { Authorization: `Bearer ${token}` } },
      envWithKv,
    );

    expect(res.status).toBe(400);
    const body = (await res.json()) as { code: string };
    expect(body.code).toBe('INVALID_UUID');
  });
});
