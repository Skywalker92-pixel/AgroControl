import { and, asc, count, eq, sql } from 'drizzle-orm';
import { withDb } from '../../db/client';
import { usuario } from '../../db/schema';
import { registrarAuditoria } from '../../lib/auditoria';
import { ROLES, type EnvBindings, type RolUsuario } from '../../types/env';

export interface UsuarioPublicRecord {
  id: string;
  username: string;
  nombreCompleto: string;
  email: string | null;
  rol: RolUsuario;
  tokenVersion: number;
  activo: boolean;
  creadoEn: Date;
  actualizadoEn: Date;
}

export interface TrabajadorActivoRecord {
  id: string;
  username: string;
  nombreCompleto: string;
  rol: RolUsuario;
  activo: boolean;
}

export interface UsuariosRepository {
  listAll(env: EnvBindings): Promise<UsuarioPublicRecord[]>;
  listActiveWorkers(env: EnvBindings): Promise<TrabajadorActivoRecord[]>;
  findById(env: EnvBindings, id: string): Promise<UsuarioPublicRecord | null>;
  existsByUsername(env: EnvBindings, username: string): Promise<boolean>;
  countActiveOwners(env: EnvBindings): Promise<number>;
  create(
    env: EnvBindings,
    params: {
      username: string;
      passwordHash: string;
      nombreCompleto: string;
      email: string | null;
      rol: RolUsuario;
      actorId: string;
      ipOrigen: string;
    },
  ): Promise<UsuarioPublicRecord>;
  updateProfile(
    env: EnvBindings,
    params: {
      id: string;
      nombreCompleto: string;
      email: string | null;
      anterior: UsuarioPublicRecord;
      actorId: string;
      ipOrigen: string;
    },
  ): Promise<UsuarioPublicRecord>;
  updateRole(
    env: EnvBindings,
    params: {
      id: string;
      nuevoRol: RolUsuario;
      rolAnterior: RolUsuario;
      actorId: string;
      ipOrigen: string;
    },
  ): Promise<UsuarioPublicRecord>;
  updateStatus(
    env: EnvBindings,
    params: {
      id: string;
      activo: boolean;
      activoAnterior: boolean;
      actorId: string;
      ipOrigen: string;
    },
  ): Promise<UsuarioPublicRecord>;
  resetPassword(
    env: EnvBindings,
    params: {
      id: string;
      passwordHash: string;
      actorId: string;
      actorUsername: string;
      ipOrigen: string;
    },
  ): Promise<UsuarioPublicRecord>;
}

const publicColumns = {
  id: usuario.id,
  username: usuario.username,
  nombreCompleto: usuario.nombreCompleto,
  email: usuario.email,
  rol: usuario.rol,
  tokenVersion: usuario.tokenVersion,
  activo: usuario.activo,
  creadoEn: usuario.creadoEn,
  actualizadoEn: usuario.actualizadoEn,
};

function mapPublicRow(row: {
  id: string;
  username: string;
  nombreCompleto: string;
  email: string | null;
  rol: string;
  tokenVersion: number;
  activo: boolean;
  creadoEn: Date;
  actualizadoEn: Date;
}): UsuarioPublicRecord {
  return {
    ...row,
    rol: row.rol as RolUsuario,
  };
}

export const drizzleUsuariosRepository: UsuariosRepository = {
  async listAll(env) {
    return withDb(env, async (db) => {
      const rows = await db
        .select(publicColumns)
        .from(usuario)
        .orderBy(asc(usuario.creadoEn));
      return rows.map(mapPublicRow);
    });
  },

  async listActiveWorkers(env) {
    return withDb(env, async (db) => {
      const rows = await db
        .select({
          id: usuario.id,
          username: usuario.username,
          nombreCompleto: usuario.nombreCompleto,
          rol: usuario.rol,
          activo: usuario.activo,
        })
        .from(usuario)
        .where(eq(usuario.activo, true))
        .orderBy(asc(usuario.nombreCompleto));

      return rows.map((r) => ({ ...r, rol: r.rol as RolUsuario }));
    });
  },

  async findById(env, id) {
    return withDb(env, async (db) => {
      const rows = await db
        .select(publicColumns)
        .from(usuario)
        .where(eq(usuario.id, id))
        .limit(1);
      return rows[0] ? mapPublicRow(rows[0]) : null;
    });
  },

  async existsByUsername(env, username) {
    return withDb(env, async (db) => {
      const rows = await db
        .select({ id: usuario.id })
        .from(usuario)
        .where(eq(usuario.username, username))
        .limit(1);
      return rows.length > 0;
    });
  },

  async countActiveOwners(env) {
    return withDb(env, async (db) => {
      const rows = await db
        .select({ total: count() })
        .from(usuario)
        .where(
          and(
            eq(usuario.rol, ROLES.ADMINISTRADOR_PROPIETARIO),
            eq(usuario.activo, true),
          ),
        );
      return Number(rows[0]?.total ?? 0);
    });
  },

  async create(env, params) {
    return withDb(env, async (db) => {
      return db.transaction(async (tx) => {
        const inserted = await tx
          .insert(usuario)
          .values({
            username: params.username,
            passwordHash: params.passwordHash,
            nombreCompleto: params.nombreCompleto,
            email: params.email,
            rol: params.rol,
            activo: true,
          })
          .returning(publicColumns);

        const created = mapPublicRow(inserted[0]);

        await registrarAuditoria(tx, {
          entidad: 'usuario',
          registroId: created.id,
          accion: 'INSERT',
          usuarioId: params.actorId,
          ipOrigen: params.ipOrigen,
          valorNuevo: {
            username: created.username,
            nombre_completo: created.nombreCompleto,
            email: created.email,
            rol: created.rol,
          },
        });

        return created;
      });
    });
  },

  async updateProfile(env, params) {
    return withDb(env, async (db) => {
      return db.transaction(async (tx) => {
        const updatedRows = await tx
          .update(usuario)
          .set({
            nombreCompleto: params.nombreCompleto,
            email: params.email,
            actualizadoEn: new Date(),
          })
          .where(eq(usuario.id, params.id))
          .returning(publicColumns);

        const updated = mapPublicRow(updatedRows[0]);

        await registrarAuditoria(tx, {
          entidad: 'usuario',
          registroId: params.id,
          accion: 'UPDATE',
          usuarioId: params.actorId,
          ipOrigen: params.ipOrigen,
          valorAnterior: {
            nombre_completo: params.anterior.nombreCompleto,
            email: params.anterior.email,
          },
          valorNuevo: {
            nombre_completo: updated.nombreCompleto,
            email: updated.email,
          },
        });

        return updated;
      });
    });
  },

  async updateRole(env, params) {
    return withDb(env, async (db) => {
      return db.transaction(async (tx) => {
        const updatedRows = await tx
          .update(usuario)
          .set({
            rol: params.nuevoRol,
            tokenVersion: sql`${usuario.tokenVersion} + 1`,
            actualizadoEn: new Date(),
          })
          .where(eq(usuario.id, params.id))
          .returning(publicColumns);

        const updated = mapPublicRow(updatedRows[0]);

        await registrarAuditoria(tx, {
          entidad: 'usuario',
          registroId: params.id,
          accion: 'UPDATE',
          usuarioId: params.actorId,
          ipOrigen: params.ipOrigen,
          valorAnterior: { rol: params.rolAnterior },
          valorNuevo: { rol: updated.rol },
        });

        return updated;
      });
    });
  },

  async updateStatus(env, params) {
    return withDb(env, async (db) => {
      return db.transaction(async (tx) => {
        const updatedRows = await tx
          .update(usuario)
          .set({
            activo: params.activo,
            ...(params.activo === false
              ? { tokenVersion: sql`${usuario.tokenVersion} + 1` }
              : {}),
            actualizadoEn: new Date(),
          })
          .where(eq(usuario.id, params.id))
          .returning(publicColumns);

        const updated = mapPublicRow(updatedRows[0]);

        await registrarAuditoria(tx, {
          entidad: 'usuario',
          registroId: params.id,
          accion: 'UPDATE',
          usuarioId: params.actorId,
          ipOrigen: params.ipOrigen,
          valorAnterior: { activo: params.activoAnterior },
          valorNuevo: { activo: updated.activo },
        });

        return updated;
      });
    });
  },

  async resetPassword(env, params) {
    return withDb(env, async (db) => {
      return db.transaction(async (tx) => {
        const updatedRows = await tx
          .update(usuario)
          .set({
            passwordHash: params.passwordHash,
            tokenVersion: sql`${usuario.tokenVersion} + 1`,
            actualizadoEn: new Date(),
          })
          .where(eq(usuario.id, params.id))
          .returning(publicColumns);

        const updated = mapPublicRow(updatedRows[0]);

        await registrarAuditoria(tx, {
          entidad: 'usuario',
          registroId: params.id,
          accion: 'RESET_PASSWORD',
          usuarioId: params.actorId,
          ipOrigen: params.ipOrigen,
          valorNuevo: {
            restablecido_por: params.actorUsername,
            timestamp: new Date().toISOString(),
          },
        });

        return updated;
      });
    });
  },
};
