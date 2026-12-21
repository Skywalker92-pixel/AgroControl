import { and, count, desc, eq, gte, lte, type SQL } from 'drizzle-orm';
import { withDb } from '../../db/client';
import { auditoria, usuario } from '../../db/schema';
import type { AccionAuditoria } from '../../lib/auditoria';
import type { EnvBindings, RolUsuario } from '../../types/env';
import type { ConsultarAuditoriaQuery } from './auditoria.schemas';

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

export interface AuditoriaPageResult {
  total: number;
  items: AuditoriaItemRecord[];
}

export interface AuditoriaRepository {
  queryPage(env: EnvBindings, filters: ConsultarAuditoriaQuery): Promise<AuditoriaPageResult>;
}

export const drizzleAuditoriaRepository: AuditoriaRepository = {
  async queryPage(env, filters) {
    return withDb(env, async (db) => {
      const conditions: SQL[] = [];

      if (filters.entidad) {
        conditions.push(eq(auditoria.entidad, filters.entidad));
      }
      if (filters.accion) {
        conditions.push(eq(auditoria.accion, filters.accion));
      }
      if (filters.usuario_id) {
        conditions.push(eq(auditoria.usuarioId, filters.usuario_id));
      }
      if (filters.registro_id) {
        conditions.push(eq(auditoria.registroId, filters.registro_id));
      }
      if (filters.desde) {
        conditions.push(gte(auditoria.fecha, new Date(filters.desde)));
      }
      if (filters.hasta) {
        conditions.push(lte(auditoria.fecha, new Date(filters.hasta)));
      }

      const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
      const offset = (filters.page - 1) * filters.limit;

      const totalRows = await db
        .select({ total: count() })
        .from(auditoria)
        .where(whereClause);

      const total = Number(totalRows[0]?.total ?? 0);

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

      return { total, items };
    });
  },
};
