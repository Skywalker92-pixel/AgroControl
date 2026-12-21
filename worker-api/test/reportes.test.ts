import { describe, it, expect } from 'vitest';
import { createApp } from '../src/index';
import { signAccessToken } from '../src/middleware/auth';
import { convertirACSV, sanitizarCeldaCSV } from '../src/routes/reportes';
import { ROLES, type AuthUser, type EnvBindings } from '../src/types/env';

const baseEnv: EnvBindings = {
  JWT_SECRET: 'test_secret_agrocontrol_cloudflare_2026_32chars',
  NODE_ENV: 'test',
  CORS_ORIGINS: 'http://localhost:5173',
};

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

describe('Seguridad CSV Formula Injection (OWASP)', () => {
  it('neutraliza fórmulas peligrosas que inicien con =, +, -, @', () => {
    expect(sanitizarCeldaCSV('=CMD|" /C calc"!A0')).toBe('"\'=CMD|"" /C calc""!A0"');
    expect(sanitizarCeldaCSV('+SUM(A1:A10)')).toBe('"\'+SUM(A1:A10)"');
    expect(sanitizarCeldaCSV('@HYPERLINK("http://evil")')).toBe('"\'@HYPERLINK(""http://evil"")"');
    expect(sanitizarCeldaCSV('-2+3')).toBe('"\'-2+3"');
  });

  it('conserva números negativos legítimos sin anteponer comilla simple', () => {
    expect(sanitizarCeldaCSV(-12.5)).toBe('"-12.5"');
    expect(sanitizarCeldaCSV('-100')).toBe('"-100"');
  });

  it('genera CSV con BOM UTF-8 y columnas escapadas', () => {
    const csv = convertirACSV(
      [{ nombre: 'Urea "Premium"', stock: 45, nota: '=EVIL()' }],
      [
        { header: 'Producto', key: 'nombre' },
        { header: 'Stock', key: 'stock' },
        { header: 'Nota', key: 'nota' },
      ],
    );
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('"Urea ""Premium""",');
    expect(csv).toContain('"\'=EVIL()"');
  });
});

describe('Seguridad RBAC en /api/reportes/*', () => {
  it('rechaza acceso sin token con 401', async () => {
    const app = createApp();
    const res = await app.request('/api/reportes/stock-almacen', {}, baseEnv);
    expect(res.status).toBe(401);
  });

  it('bloquea con 403 a un VENDEDOR en reportes gerenciales y Kárdex', async () => {
    const app = createApp();
    const vendedor: AuthUser = {
      id: 'e0000000-0000-0000-0000-000000000004',
      username: 'vendedor1',
      nombre_completo: 'Vendedor Ruta',
      rol: ROLES.VENDEDOR,
      token_version: 1,
    };
    const envWithKv: EnvBindings = { ...baseEnv, AGRO_KV: createMockKv(vendedor) };
    const token = await signAccessToken(vendedor, envWithKv);

    const rutas = [
      '/api/reportes/stock-almacen',
      '/api/reportes/movimientos-kardex',
      '/api/reportes/conciliacion',
      '/api/reportes/distribucion/resumen-rutas',
      '/api/reportes/distribucion/incidencias',
    ];

    for (const ruta of rutas) {
      const res = await app.request(
        ruta,
        { headers: { Authorization: `Bearer ${token}` } },
        envWithKv,
      );
      expect(res.status).toBe(403);
    }
  });

  it('rechaza UUID inválido en query ubicacion_id con 400', async () => {
    const app = createApp();
    const admin: AuthUser = {
      id: 'e0000000-0000-0000-0000-000000000001',
      username: 'alipio.admin',
      nombre_completo: 'Sr. Alipio',
      rol: ROLES.ADMINISTRADOR_PROPIETARIO,
      token_version: 1,
    };
    const envWithKv: EnvBindings = { ...baseEnv, AGRO_KV: createMockKv(admin) };
    const token = await signAccessToken(admin, envWithKv);

    const res = await app.request(
      '/api/reportes/conciliacion?ubicacion_id=no-es-uuid',
      { headers: { Authorization: `Bearer ${token}` } },
      envWithKv,
    );
    expect(res.status).toBe(400);
  });
});
