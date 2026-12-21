import { and, asc, eq, inArray, ne, type SQL } from 'drizzle-orm';
import { withDb } from '../../db/client';
import { ubicacion } from '../../db/schema';
import { registrarAuditoria } from '../../lib/auditoria';
import type { EnvBindings } from '../../types/env';
import type { TipoUbicacion } from './almacenes.schemas';

export interface UbicacionSummary {
  id: string;
  codigo: string;
  nombre: string;
  tipo: TipoUbicacion;
  activo: boolean;
}

export interface UbicacionRecord {
  id: string;
  tipo: TipoUbicacion;
  padreId: string | null;
  codigo: string;
  nombre: string;
  vehiculoId: string | null;
  trabajadorId: string | null;
  activo: boolean;
  creadoEn: Date;
  actualizadoEn: Date;
  padre?: UbicacionSummary | null;
  hijos?: UbicacionSummary[];
}

export interface AlmacenesRepository {
  list(
    env: EnvBindings,
    filters: { tipo?: TipoUbicacion; padreId?: string; soloActivos: boolean },
  ): Promise<UbicacionRecord[]>;
  findById(env: EnvBindings, id: string): Promise<UbicacionRecord | null>;
  findByCodigo(env: EnvBindings, codigo: string, excludeId?: string): Promise<UbicacionRecord | null>;
  create(
    env: EnvBindings,
    params: {
      tipo: 'ALMACEN' | 'ZONA';
      codigo: string;
      nombre: string;
      padreId: string | null;
      actorId: string;
      ipOrigen: string;
    },
  ): Promise<UbicacionRecord>;
  update(
    env: EnvBindings,
    params: {
      id: string;
      codigo: string;
      nombre: string;
      padreId: string | null;
      activo: boolean;
      anterior: UbicacionRecord;
      actorId: string;
      ipOrigen: string;
    },
  ): Promise<UbicacionRecord>;
}

function mapUbicacionRow(row: typeof ubicacion.$inferSelect): UbicacionRecord {
  return {
    id: row.id,
    tipo: row.tipo as TipoUbicacion,
    padreId: row.padreId,
    codigo: row.codigo,
    nombre: row.nombre,
    vehiculoId: row.vehiculoId,
    trabajadorId: row.trabajadorId,
    activo: row.activo,
    creadoEn: row.creadoEn,
    actualizadoEn: row.actualizadoEn,
  };
}

export const drizzleAlmacenesRepository: AlmacenesRepository = {
  async list(env, filters) {
    return withDb(env, async (db) => {
      const conditions: SQL[] = [];
      if (filters.tipo) {
        conditions.push(eq(ubicacion.tipo, filters.tipo));
      }
      if (filters.padreId) {
        conditions.push(eq(ubicacion.padreId, filters.padreId));
      }
      if (filters.soloActivos) {
        conditions.push(eq(ubicacion.activo, true));
      }

      const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
      const rows = await db
        .select()
        .from(ubicacion)
        .where(whereClause)
        .orderBy(asc(ubicacion.nombre));

      if (rows.length === 0) return [];

      const parentIds = rows.map((r) => r.id);
      const childRows = await db
        .select({
          id: ubicacion.id,
          padreId: ubicacion.padreId,
          codigo: ubicacion.codigo,
          nombre: ubicacion.nombre,
          tipo: ubicacion.tipo,
          activo: ubicacion.activo,
        })
        .from(ubicacion)
        .where(and(inArray(ubicacion.padreId, parentIds), eq(ubicacion.activo, true)))
        .orderBy(asc(ubicacion.nombre));

      const childrenByParent = new Map<string, UbicacionSummary[]>();
      for (const child of childRows) {
        if (!child.padreId) continue;
        const list = childrenByParent.get(child.padreId) ?? [];
        list.push({
          id: child.id,
          codigo: child.codigo,
          nombre: child.nombre,
          tipo: child.tipo as TipoUbicacion,
          activo: child.activo,
        });
        childrenByParent.set(child.padreId, list);
      }

      return rows.map((r) => ({
        ...mapUbicacionRow(r),
        hijos: childrenByParent.get(r.id) ?? [],
      }));
    });
  },

  async findById(env, id) {
    return withDb(env, async (db) => {
      const rows = await db
        .select()
        .from(ubicacion)
        .where(eq(ubicacion.id, id))
        .limit(1);

      const row = rows[0];
      if (!row) return null;

      let padre: UbicacionSummary | null = null;
      if (row.padreId) {
        const parentRows = await db
          .select({
            id: ubicacion.id,
            codigo: ubicacion.codigo,
            nombre: ubicacion.nombre,
            tipo: ubicacion.tipo,
            activo: ubicacion.activo,
          })
          .from(ubicacion)
          .where(eq(ubicacion.id, row.padreId))
          .limit(1);
        if (parentRows[0]) {
          padre = {
            ...parentRows[0],
            tipo: parentRows[0].tipo as TipoUbicacion,
          };
        }
      }

      const childRows = await db
        .select({
          id: ubicacion.id,
          codigo: ubicacion.codigo,
          nombre: ubicacion.nombre,
          tipo: ubicacion.tipo,
          activo: ubicacion.activo,
        })
        .from(ubicacion)
        .where(eq(ubicacion.padreId, row.id))
        .orderBy(asc(ubicacion.nombre));

      return {
        ...mapUbicacionRow(row),
        padre,
        hijos: childRows.map((c) => ({ ...c, tipo: c.tipo as TipoUbicacion })),
      };
    });
  },

  async findByCodigo(env, codigo, excludeId) {
    return withDb(env, async (db) => {
      const whereClause = excludeId
        ? and(eq(ubicacion.codigo, codigo), ne(ubicacion.id, excludeId))
        : eq(ubicacion.codigo, codigo);

      const rows = await db
        .select()
        .from(ubicacion)
        .where(whereClause)
        .limit(1);

      return rows[0] ? mapUbicacionRow(rows[0]) : null;
    });
  },

  async create(env, params) {
    return withDb(env, async (db) => {
      return db.transaction(async (tx) => {
        const inserted = await tx
          .insert(ubicacion)
          .values({
            tipo: params.tipo,
            codigo: params.codigo,
            nombre: params.nombre,
            padreId: params.padreId,
            activo: true,
          })
          .returning();

        const created = mapUbicacionRow(inserted[0]);

        await registrarAuditoria(tx, {
          entidad: 'ubicacion',
          registroId: created.id,
          accion: 'INSERT',
          usuarioId: params.actorId,
          ipOrigen: params.ipOrigen,
          valorNuevo: {
            tipo: created.tipo,
            codigo: created.codigo,
            nombre: created.nombre,
            padre_id: created.padreId,
          },
        });

        return created;
      });
    });
  },

  async update(env, params) {
    return withDb(env, async (db) => {
      return db.transaction(async (tx) => {
        const updatedRows = await tx
          .update(ubicacion)
          .set({
            codigo: params.codigo,
            nombre: params.nombre,
            padreId: params.padreId,
            activo: params.activo,
            actualizadoEn: new Date(),
          })
          .where(eq(ubicacion.id, params.id))
          .returning();

        const updated = mapUbicacionRow(updatedRows[0]);

        await registrarAuditoria(tx, {
          entidad: 'ubicacion',
          registroId: params.id,
          accion: 'UPDATE',
          usuarioId: params.actorId,
          ipOrigen: params.ipOrigen,
          valorAnterior: {
            codigo: params.anterior.codigo,
            nombre: params.anterior.nombre,
            padre_id: params.anterior.padreId,
            activo: params.anterior.activo,
          },
          valorNuevo: {
            codigo: updated.codigo,
            nombre: updated.nombre,
            padre_id: updated.padreId,
            activo: updated.activo,
          },
        });

        return updated;
      });
    });
  },
};
