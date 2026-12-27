import { Hono } from 'hono';
import { sql } from 'drizzle-orm';
import { withDb } from '../db/client';
import type { AppContext } from '../types/env';

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_TTL_SECONDS = 900; // 15 minutos

/**
 * Comparación en tiempo constante usando SHA-256 (Web Crypto) para evitar timing attacks.
 */
async function timingSafeCompare(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [hashA, hashB] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(a)),
    crypto.subtle.digest('SHA-256', enc.encode(b)),
  ]);
  const bytesA = new Uint8Array(hashA);
  const bytesB = new Uint8Array(hashB);
  let diff = 0;
  for (let i = 0; i < bytesA.length; i++) {
    diff |= bytesA[i] ^ bytesB[i];
  }
  return diff === 0;
}

export const respaldosRoutes = new Hono<AppContext>();

/**
 * GET /api/sistema/respaldos (RF-130 — Blindado exclusivo para desarrolladores ProFarm/Automatrix)
 *
 * Seguridad anti-ataques:
 *  1. Requiere clave secreta DEV_BACKUPS_KEY vía header X-Dev-Access-Key (nunca en URL ni código fuente).
 *  2. Comparación en tiempo constante (anti timing-attack).
 *  3. Rate-limit estricto por IP en AGRO_KV (máx 5 fallos / 15 min -> HTTP 429).
 *  4. Ante clave ausente o incorrecta devuelve 404 genérico (oculta existencia del endpoint a escáneres).
 *  5. Jamás expone tokens, contraseñas ni URLs de base de datos.
 */
respaldosRoutes.get('/', async (c) => {
  const clientIp = c.get('clientIp') ?? 'unknown';
  const kvKey = `dev_backups_fail:${clientIp}`;
  const expectedKey = c.env.DEV_BACKUPS_KEY?.trim();
  const providedKey = c.req.header('X-Dev-Access-Key')?.trim() ?? '';

  // 1. Verificar bloqueo temporal por fuerza bruta en AGRO_KV
  if (c.env.AGRO_KV) {
    try {
      const failsRaw = await c.env.AGRO_KV.get(kvKey);
      const fails = failsRaw ? Number(failsRaw) : 0;
      if (fails >= MAX_FAILED_ATTEMPTS) {
        console.warn(
          JSON.stringify({
            level: 'WARN',
            event: 'DEV_BACKUPS_RATE_LIMITED',
            ip: clientIp,
            timestamp: new Date().toISOString(),
          }),
        );
        return c.json(
          {
            statusCode: 429,
            code: 'TOO_MANY_REQUESTS',
            message: 'Demasiados intentos fallidos. Acceso bloqueado temporalmente por 15 minutos.',
          },
          429,
        );
      }
    } catch {
      // Continuar de forma segura si KV falla
    }
  }

  // 2. Validar clave secreta en tiempo constante (si falla, 404 oculto + sumar contador)
  const autorizado =
    Boolean(expectedKey) &&
    Boolean(providedKey) &&
    (await timingSafeCompare(providedKey, expectedKey!));

  if (!autorizado) {
    if (c.env.AGRO_KV) {
      try {
        const current = Number((await c.env.AGRO_KV.get(kvKey)) ?? '0');
        await c.env.AGRO_KV.put(kvKey, String(current + 1), {
          expirationTtl: LOCKOUT_TTL_SECONDS,
        });
      } catch {
        // Ignorar fallo transitorio de KV
      }
    }
    console.warn(
      JSON.stringify({
        level: 'WARN',
        event: 'DEV_BACKUPS_UNAUTHORIZED_ACCESS',
        ip: clientIp,
        timestamp: new Date().toISOString(),
      }),
    );
    return c.json(
      {
        statusCode: 404,
        code: 'NOT_FOUND',
        message: 'Ruta no encontrada.',
      },
      404,
    );
  }

  // Limpiar intentos fallidos al autenticarse correctamente
  if (c.env.AGRO_KV) {
    c.env.AGRO_KV.delete(kvKey).catch(() => {});
  }

  // 3. Verificar salud real de Neon PostgreSQL + tabla count
  let dbStatus: {
    connected: boolean;
    latencyMs: number;
    databaseSizePretty: string | null;
  } = { connected: false, latencyMs: 0, databaseSizePretty: null };

  try {
    const t0 = Date.now();
    const sizePretty = await withDb(c.env, async (db) => {
      const res = await db.execute<{ size: string }>(
        sql`SELECT pg_size_pretty(pg_database_size(current_database())) AS size`,
      );
      return res.rows[0]?.size ?? null;
    });
    dbStatus = {
      connected: true,
      latencyMs: Date.now() - t0,
      databaseSizePretty: sizePretty,
    };
  } catch {
    dbStatus.connected = false;
  }

  // 4. Consultar estado de respaldos automáticos en GitHub Actions (si GITHUB_TOKEN + GITHUB_REPO están configurados)
  const githubRepo = c.env.GITHUB_REPO?.trim() || 'yordichaname2323-a11y/AgroControl';
  let githubRuns: Array<{
    id: number;
    status: string;
    conclusion: string | null;
    created_at: string;
    updated_at: string;
    run_number: number;
  }> = [];
  let githubStatus: 'CONNECTED' | 'UNCONFIGURED' | 'ERROR' = 'UNCONFIGURED';

  if (c.env.GITHUB_TOKEN) {
    try {
      const ghRes = await fetch(
        `https://api.github.com/repos/${githubRepo}/actions/workflows/backup-neon.yml/runs?per_page=10`,
        {
          headers: {
            Authorization: `Bearer ${c.env.GITHUB_TOKEN}`,
            Accept: 'application/vnd.github+json',
            'User-Agent': 'AgroControl-Pro-DevMonitor',
          },
        },
      );
      if (ghRes.ok) {
        const json = (await ghRes.json()) as {
          workflow_runs?: Array<{
            id: number;
            status: string;
            conclusion: string | null;
            created_at: string;
            updated_at: string;
            run_number: number;
          }>;
        };
        githubRuns = (json.workflow_runs ?? []).map((r) => ({
          id: r.id,
          status: r.status,
          conclusion: r.conclusion,
          created_at: r.created_at,
          updated_at: r.updated_at,
          run_number: r.run_number,
        }));
        githubStatus = 'CONNECTED';
      } else {
        githubStatus = 'ERROR';
      }
    } catch {
      githubStatus = 'ERROR';
    }
  }

  return c.json({
    sistema: 'AgroControl Pro · Monitor de Respaldos (ProFarm / Automatrix)',
    timestamp: new Date().toISOString(),
    cifrado: 'AES-256-CBC + PBKDF2',
    frecuencia: 'Diaria 02:00 AM (Hora Perú · 07:00 UTC)',
    retencion_dias: 30,
    base_datos: dbStatus,
    github_actions: {
      estado: githubStatus,
      workflow: 'backup-neon.yml',
      ultimas_ejecuciones: githubRuns,
    },
  });
});
