import { eq, sql } from 'drizzle-orm';
import { withDb } from '../../db/client';
import { usuario } from '../../db/schema';
import { registrarAuditoria, type RegistroAuditoriaInput } from '../../lib/auditoria';
import type { EnvBindings, RolUsuario } from '../../types/env';

export const ANONYMOUS_AUDIT_UUID = '00000000-0000-0000-0000-000000000000';

export interface AuthUserRecord {
  id: string;
  username: string;
  passwordHash: string;
  nombreCompleto: string;
  email: string | null;
  rol: RolUsuario;
  tokenVersion: number;
  activo: boolean;
}

export interface AuthRepository {
  findByUsername(env: EnvBindings, username: string): Promise<AuthUserRecord | null>;
  findById(env: EnvBindings, id: string): Promise<AuthUserRecord | null>;
  recordLoginAudit(env: EnvBindings, audit: Omit<RegistroAuditoriaInput, 'registroId'> & { registroId?: string }): Promise<void>;
  updateOwnPassword(
    env: EnvBindings,
    params: {
      userId: string;
      newPasswordHash: string;
      ipOrigen: string;
    },
  ): Promise<{ tokenVersion: number }>;
}

export const drizzleAuthRepository: AuthRepository = {
  async findByUsername(env, username) {
    return withDb(env, async (db) => {
      const rows = await db
        .select({
          id: usuario.id,
          username: usuario.username,
          passwordHash: usuario.passwordHash,
          nombreCompleto: usuario.nombreCompleto,
          email: usuario.email,
          rol: usuario.rol,
          tokenVersion: usuario.tokenVersion,
          activo: usuario.activo,
        })
        .from(usuario)
        .where(eq(usuario.username, username))
        .limit(1);

      const row = rows[0];
      if (!row) return null;
      return {
        ...row,
        rol: row.rol as RolUsuario,
      };
    });
  },

  async findById(env, id) {
    return withDb(env, async (db) => {
      const rows = await db
        .select({
          id: usuario.id,
          username: usuario.username,
          passwordHash: usuario.passwordHash,
          nombreCompleto: usuario.nombreCompleto,
          email: usuario.email,
          rol: usuario.rol,
          tokenVersion: usuario.tokenVersion,
          activo: usuario.activo,
        })
        .from(usuario)
        .where(eq(usuario.id, id))
        .limit(1);

      const row = rows[0];
      if (!row) return null;
      return {
        ...row,
        rol: row.rol as RolUsuario,
      };
    });
  },

  async recordLoginAudit(env, audit) {
    try {
      await withDb(env, async (db) => {
        await registrarAuditoria(db, {
          ...audit,
          registroId: audit.registroId ?? ANONYMOUS_AUDIT_UUID,
        });
      });
    } catch {
      // Un fallo al registrar bitácora de intento de login no debe ocultar la respuesta de autenticación
    }
  },

  async updateOwnPassword(env, { userId, newPasswordHash, ipOrigen }) {
    return withDb(env, async (db) => {
      return db.transaction(async (tx) => {
        const updated = await tx
          .update(usuario)
          .set({
            passwordHash: newPasswordHash,
            tokenVersion: sql`${usuario.tokenVersion} + 1`,
            actualizadoEn: new Date(),
          })
          .where(eq(usuario.id, userId))
          .returning({ tokenVersion: usuario.tokenVersion });

        const nextVersion = updated[0]?.tokenVersion ?? 2;

        await registrarAuditoria(tx, {
          entidad: 'usuario',
          registroId: userId,
          accion: 'CAMBIO_PASSWORD',
          usuarioId: userId,
          ipOrigen,
          valorNuevo: {
            cambio_propio: true,
            token_version: nextVersion,
          },
        });

        return { tokenVersion: nextVersion };
      });
    });
  },
};
