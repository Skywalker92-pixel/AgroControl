import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { withDb } from '../db/client';
import { configuracionEmpresa } from '../db/schema';
import { registrarAuditoria } from '../lib/auditoria';
import { authMiddleware, requireRoles } from '../middleware/auth';
import { parseJsonBody } from '../middleware/validate';
import { ROLES, type AppContext } from '../types/env';

export const CONFIG_EMPRESA_KV_KEY = 'configuracion_empresa:singleton';
const CONFIG_EMPRESA_TTL_SECONDS = 3600;
const SINGLETON_AUDIT_UUID = '00000000-0000-0000-0000-000000000001';

export const actualizarConfiguracionEmpresaSchema = z.object({
  ruc: z
    .string({ error: 'El RUC es obligatorio.' })
    .trim()
    .regex(/^\d{11}$/, 'El RUC debe tener exactamente 11 dígitos numéricos.'),
  razon_social: z
    .string({ error: 'La razón social es obligatoria.' })
    .trim()
    .min(2, 'La razón social debe tener al menos 2 caracteres.')
    .max(200, 'La razón social no debe exceder 200 caracteres.'),
  nombre_comercial: z.string().trim().max(150).nullable().optional(),
  direccion: z.string().trim().max(250).nullable().optional(),
  telefono: z.string().trim().max(30).nullable().optional(),
  email: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
    z.string().trim().email('Correo electrónico inválido.').max(100).nullable().optional(),
  ),
  logo_url: z.string().trim().max(1000).nullable().optional(),
  moneda_simbolo: z.string().trim().min(1).max(5).optional().default('S/'),
  moneda_codigo: z.string().trim().min(2).max(5).optional().default('PEN'),
  igv_porcentaje: z.coerce
    .number()
    .min(0, 'El IGV no puede ser negativo.')
    .max(100, 'El IGV no puede superar 100%.')
    .optional()
    .default(18),
});

function serializeConfig(row: typeof configuracionEmpresa.$inferSelect) {
  return {
    id: row.id,
    ruc: row.ruc,
    razon_social: row.razonSocial,
    nombre_comercial: row.nombreComercial,
    direccion: row.direccion,
    telefono: row.telefono,
    email: row.email,
    logo_url: row.logoUrl,
    moneda_simbolo: row.monedaSimbolo,
    moneda_codigo: row.monedaCodigo,
    igv_porcentaje: Number(row.igvPorcentaje),
    actualizado_por: row.actualizadoPor,
    actualizado_en: row.actualizadoEn,
  };
}

export const configuracionRoutes = new Hono<AppContext>();

configuracionRoutes.use('*', authMiddleware);

// GET /api/configuracion/empresa (con caché en AGRO_KV si existe)
configuracionRoutes.get('/empresa', async (c) => {
  if (c.env.AGRO_KV) {
    try {
      const cached = await c.env.AGRO_KV.get<Record<string, unknown>>(
        CONFIG_EMPRESA_KV_KEY,
        'json',
      );
      if (cached) {
        return c.json(cached);
      }
    } catch {
      // Fallback a Neon ante fallo transitorio de lectura en KV
    }
  }

  const config = await withDb(c.env, async (db) => {
    const [row] = await db
      .select()
      .from(configuracionEmpresa)
      .where(eq(configuracionEmpresa.id, 1))
      .limit(1);

    if (row) return serializeConfig(row);

    return {
      id: 1,
      ruc: '20608945123',
      razon_social: 'AGROCONTROL DISTRIBUCIONES S.A.C.',
      nombre_comercial: 'AgroControl Pro',
      direccion: 'Ica, Perú',
      telefono: '',
      email: null,
      logo_url: null,
      moneda_simbolo: 'S/',
      moneda_codigo: 'PEN',
      igv_porcentaje: 18,
      actualizado_por: null,
      actualizado_en: new Date().toISOString(),
    };
  });

  if (c.env.AGRO_KV) {
    try {
      await c.env.AGRO_KV.put(CONFIG_EMPRESA_KV_KEY, JSON.stringify(config), {
        expirationTtl: CONFIG_EMPRESA_TTL_SECONDS,
      });
    } catch {
      // No interrumpir respuesta si KV falla al escribir
    }
  }

  return c.json(config);
});

// PUT (y PATCH) /api/configuracion/empresa — solo ADMINISTRADOR_PROPIETARIO
const updateEmpresaHandler = async (c: Context<AppContext>) => {
  const actor = c.get('user')!;
  const clientIp = c.get('clientIp') ?? '127.0.0.1';
  const dto = await parseJsonBody(c, actualizarConfiguracionEmpresaSchema);

  const saved = await withDb(c.env, async (db) => {
    return db.transaction(async (tx) => {
      const [anterior] = await tx
        .select()
        .from(configuracionEmpresa)
        .where(eq(configuracionEmpresa.id, 1))
        .limit(1);

      let updatedRow: typeof configuracionEmpresa.$inferSelect;

      if (anterior) {
        const [updated] = await tx
          .update(configuracionEmpresa)
          .set({
            ruc: dto.ruc,
            razonSocial: dto.razon_social.trim(),
            nombreComercial: dto.nombre_comercial?.trim() || null,
            direccion: dto.direccion?.trim() || null,
            telefono: dto.telefono?.trim() || null,
            email: dto.email ?? null,
            logoUrl: dto.logo_url?.trim() || null,
            monedaSimbolo: dto.moneda_simbolo,
            monedaCodigo: dto.moneda_codigo.toUpperCase(),
            igvPorcentaje: dto.igv_porcentaje.toFixed(2),
            actualizadoPor: actor.id,
            actualizadoEn: new Date(),
          })
          .where(eq(configuracionEmpresa.id, 1))
          .returning();
        updatedRow = updated;
      } else {
        const [inserted] = await tx
          .insert(configuracionEmpresa)
          .values({
            id: 1,
            ruc: dto.ruc,
            razonSocial: dto.razon_social.trim(),
            nombreComercial: dto.nombre_comercial?.trim() || null,
            direccion: dto.direccion?.trim() || null,
            telefono: dto.telefono?.trim() || null,
            email: dto.email ?? null,
            logoUrl: dto.logo_url?.trim() || null,
            monedaSimbolo: dto.moneda_simbolo,
            monedaCodigo: dto.moneda_codigo.toUpperCase(),
            igvPorcentaje: dto.igv_porcentaje.toFixed(2),
            actualizadoPor: actor.id,
          })
          .returning();
        updatedRow = inserted;
      }

      const serialized = serializeConfig(updatedRow);

      await registrarAuditoria(tx, {
        entidad: 'configuracion_empresa',
        registroId: SINGLETON_AUDIT_UUID,
        accion: anterior ? 'UPDATE' : 'INSERT',
        usuarioId: actor.id,
        ipOrigen: clientIp,
        valorAnterior: anterior
          ? {
              ruc: anterior.ruc,
              razon_social: anterior.razonSocial,
              igv_porcentaje: Number(anterior.igvPorcentaje),
            }
          : null,
        valorNuevo: {
          ruc: serialized.ruc,
          razon_social: serialized.razon_social,
          igv_porcentaje: serialized.igv_porcentaje,
        },
      });

      return serialized;
    });
  });

  // Invalidar caché en AGRO_KV al editar configuración
  if (c.env.AGRO_KV) {
    await c.env.AGRO_KV.delete(CONFIG_EMPRESA_KV_KEY);
  }

  return c.json(saved);
};

configuracionRoutes.put(
  '/empresa',
  requireRoles(ROLES.ADMINISTRADOR_PROPIETARIO),
  updateEmpresaHandler,
);
configuracionRoutes.patch(
  '/empresa',
  requireRoles(ROLES.ADMINISTRADOR_PROPIETARIO),
  updateEmpresaHandler,
);
