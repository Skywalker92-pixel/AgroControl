import { describe, it, expect } from 'vitest';
import { createApp } from '../src/index';
import type { EnvBindings } from '../src/types/env';

const baseEnv: EnvBindings = {
  JWT_SECRET: 'test_secret_agrocontrol_cloudflare_2026_32chars',
  NODE_ENV: 'test',
  CORS_ORIGINS: 'http://localhost:5173',
};

describe('Worker API Base (Seguridad, Health y NotFound)', () => {
  it('responde 503 degraded en /api/health cuando no hay DATABASE_URL configurada', async () => {
    const app = createApp();
    const res = await app.request('/api/health', {}, baseEnv);

    expect(res.status).toBe(503);
    const body = (await res.json()) as { status: string; database: string };
    expect(body.status).toBe('degraded');
    expect(body.database).toBe('unconfigured');
    expect(res.headers.get('x-request-id')).toBeTruthy();
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('responde 404 estructurado con requestId para rutas inexistentes', async () => {
    const app = createApp();
    const res = await app.request('/api/no-existe', {}, baseEnv);

    expect(res.status).toBe(404);
    const body = (await res.json()) as { code: string; requestId: string };
    expect(body.code).toBe('NOT_FOUND');
    expect(body.requestId).toBeTruthy();
  });

  it('bloquea orígenes CORS no autorizados', async () => {
    const app = createApp();
    const res = await app.request(
      '/api/health',
      { headers: { Origin: 'https://sitio-malicioso.example' } },
      baseEnv,
    );

    expect(res.headers.get('access-control-allow-origin')).toBeNull();
  });
});
