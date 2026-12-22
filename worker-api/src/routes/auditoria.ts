import { Hono } from 'hono';
import { z } from 'zod';
import { and, desc, eq, gte, lte, sql, type SQL } from 'drizzle-orm';
import { withDb } from '../db/client';
import { auditoria, usuario } from '../db/schema';
import type { AccionAuditoria } from '../lib/auditoria';
import { authMiddleware, requireRoles } from '../middleware/auth';
import { AppError } from '../middleware/error-handler';
import { parseQueryParams, uuidCustomSchema } from '../middleware/validate';
import { ROLES, type AppContext, type EnvBindings, type RolUsuario } from '../types/env';

export const ACCIONES_AUDITORIA = [
  'INSERT',
  'UPDATE',
  'DELETE',
  'ANULACION',
  'AJUSTE',
  'LOGIN',
  'LOGOUT',
  'CAMBIO_PASSWORD',
  'RESET_PASSWORD',
  'RESOLUCION',
] as const satisfies readonly AccionAuditoria[];

const optionalIsoDateSchema = z
  .string()
  .trim()
  .refine((val) => !Number.isNaN(Date.parse(val)), {
    message: 'Formato de fecha inválido (use ISO 8601).',
  })
  .optional();

export const consultarAuditoriaQuerySchema = z.object({
  entidad: z.string().trim().min(1).max(50).optional(),
  accion: z.enum(ACCIONES_AUDITORIA, { error: 'Acción de auditoría inválida.' }).optional(),
  usuario_id: uuidCustomSchema.optional(),
  registro_id: uuidCustomSchema.optional(),
  desde: optionalIsoDateSchema,
  hasta: optionalIsoDateSchema,
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export type ConsultarAuditoriaQuery = z.infer<typeof consultarAuditoriaQuerySchema>;

export interface AuditoriaItemRecord {
  id: string;
  entidad: string;
  registroId: string;
  accion: AccionAuditoria;
  valorAnterior: unknown;
  valorNuevo: unknown;
  usuarioId: string | null;
  dispositivoId: string | null;
  ipOrigen: string | null;
  fecha: Date;
  usuario: {
    id: string;
    username: string;
    nombreCompleto: string;
    rol: RolUsuario;
  } | null;
}

export interface AuditoriaStore {
  queryPage(
    env: EnvBindings,
    filters: ConsultarAuditoriaQuery,
  ): Promise<{ total: number; items: AuditoriaItemRecord[] }>;
}

export const drizzleAuditoriaStore: AuditoriaStore = {
  async queryPage(env, filters) {
    return withDb(env, async (db) => {
      const conditions: SQL[] = [];

      if (filters.entidad) conditions.push(eq(auditoria.entidad, filters.entidad));
      if (filters.accion) conditions.push(eq(auditoria.accion, filters.accion));
      if (filters.usuario_id) conditions.push(eq(auditoria.usuarioId, filters.usuario_id));
      if (filters.registro_id) conditions.push(eq(auditoria.registroId, filters.registro_id));
      if (filters.desde) conditions.push(gte(auditoria.fecha, new Date(filters.desde)));
      if (filters.hasta) conditions.push(lte(auditoria.fecha, new Date(filters.hasta)));

      const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
      const offset = (filters.page - 1) * filters.limit;

      const [{ total }] = await db
        .select({ total: sql<number>`count(*)::int` })
        .from(auditoria)
        .where(whereClause);

      const rows = await db
        .select({
          id: auditoria.id,
          entidad: auditoria.entidad,
          registroId: auditoria.registroId,
          accion: auditoria.accion,
          valorAnterior: auditoria.valorAnterior,
          valorNuevo: auditoria.valorNuevo,
          usuarioId: auditoria.usuarioId,
          dispositivoId: auditoria.dispositivoId,
          ipOrigen: auditoria.ipOrigen,
          fecha: auditoria.fecha,
          uId: usuario.id,
          uUsername: usuario.username,
          uNombreCompleto: usuario.nombreCompleto,
          uRol: usuario.rol,
        })
        .from(auditoria)
        .leftJoin(usuario, eq(auditoria.usuarioId, usuario.id))
        .where(whereClause)
        .orderBy(desc(auditoria.fecha))
        .limit(filters.limit)
        .offset(offset);

      const items: AuditoriaItemRecord[] = rows.map((r) => ({
        id: r.id,
        entidad: r.entidad,
        registroId: r.registroId,
        accion: r.accion as AccionAuditoria,
        valorAnterior: r.valorAnterior,
        valorNuevo: r.valorNuevo,
        usuarioId: r.usuarioId,
        dispositivoId: r.dispositivoId,
        ipOrigen: r.ipOrigen,
        fecha: r.fecha,
        usuario: r.uId
          ? {
              id: r.uId,
              username: r.uUsername!,
              nombreCompleto: r.uNombreCompleto!,
              rol: r.uRol as RolUsuario,
            }
          : null,
      }));

      return { total: Number(total ?? 0), items };
    });
  },
};

export function createAuditoriaRoutes(store: AuditoriaStore = drizzleAuditoriaStore) {
  const router = new Hono<AppContext>();

  router.use(
    '*',
    authMiddleware,
    requireRoles(
      ROLES.ADMINISTRADOR_PROPIETARIO,
      ROLES.ADMINISTRADOR_SECUNDARIO,
    ),
  );

  router.get('/', async (c) => {
    const filters = parseQueryParams(c, consultarAuditoriaQuerySchema);

    if (
      filters.desde &&
      filters.hasta &&
      new Date(filters.desde).getTime() > new Date(filters.hasta).getTime()
    ) {
      throw new AppError(
        400,
        "El parámetro 'desde' no puede ser posterior a 'hasta'.",
        'INVALID_DATE_RANGE',
      );
    }

    const { total, items } = await store.queryPage(c.env, filters);
    const totalPages = Math.max(1, Math.ceil(total / filters.limit));

    c.header('X-Total-Count', String(total));
    c.header('X-Page', String(filters.page));
    c.header('X-Limit', String(filters.limit));

    return c.json({
      total,
      page: filters.page,
      limit: filters.limit,
      total_pages: totalPages,
      items: items.map((item) => ({
        id: item.id,
        entidad: item.entidad,
        registro_id: item.registroId,
        accion: item.accion,
        valor_anterior: item.valorAnterior,
        valor_nuevo: item.valorNuevo,
        usuario_id: item.usuarioId,
        dispositivo_id: item.dispositivoId,
        ip_origen: item.ipOrigen,
        fecha: item.fecha.toISOString(),
        usuario: item.usuario
          ? {
              id: item.usuario.id,
              username: item.usuario.username,
              nombre_completo: item.usuario.nombreCompleto,
              rol: item.usuario.rol,
            }
          : null,
      })),
    });
  });

  return router;
}

export const auditoriaRoutes = createAuditoriaRoutes();
