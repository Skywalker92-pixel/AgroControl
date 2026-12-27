import { Hono } from 'hono';
import { z } from 'zod';
import { and, asc, eq, ilike, or, sql, type SQL } from 'drizzle-orm';
import { withDb } from '../db/client';
import { usuario } from '../db/schema';
import { registrarAuditoria } from '../lib/auditoria';
import { hashPassword } from '../lib/password';
import {
  authMiddleware,
  invalidateUserSessionCache,
  requireRoles,
} from '../middleware/auth';
import { AppError } from '../middleware/error-handler';
import {
  parseJsonBody,
  parseQueryParams,
  parseUuidParam,
} from '../middleware/validate';
import { ROLES, type AppContext, type AuthUser, type EnvBindings, type RolUsuario } from '../types/env';
import { passwordStrengthSchema } from './auth';

export const ROL_USUARIO_VALUES = [
  ROLES.ADMINISTRADOR_PROPIETARIO,
  ROLES.ADMINISTRADOR_SECUNDARIO,
  ROLES.OPERADOR_ALMACEN,
  ROLES.VENDEDOR,
] as const satisfies readonly RolUsuario[];

const optionalEmailSchema = z.preprocess(
  (val) => (typeof val === 'string' && val.trim() === '' ? null : val),
  z
    .string({ error: 'El correo electrónico debe ser una cadena de texto.' })
    .trim()
    .email('El formato de correo electrónico no es válido.')
    .max(100, 'El correo electrónico no debe exceder 100 caracteres.')
    .nullable()
    .optional(),
);

export const listarUsuariosQuerySchema = z.object({
  busqueda: z.string().trim().optional(),
  rol: z.enum(ROL_USUARIO_VALUES, { error: 'Rol de filtro inválido.' }).optional(),
  soloActivos: z.enum(['true', 'false']).optional(),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
});

export const crearUsuarioSchema = z.object({
  username: z
    .string({ error: 'El nombre de usuario debe ser una cadena de texto.' })
    .trim()
    .min(3, 'El nombre de usuario debe tener al menos 3 caracteres.')
    .max(50, 'El nombre de usuario no debe exceder 50 caracteres.'),
  password: passwordStrengthSchema,
  nombre_completo: z
    .string({ error: 'El nombre completo debe ser una cadena de texto.' })
    .trim()
    .min(1, 'El nombre completo es obligatorio.')
    .max(150, 'El nombre completo no debe exceder 150 caracteres.'),
  email: optionalEmailSchema,
  rol: z.enum(ROL_USUARIO_VALUES, {
    error: 'El rol especificado no es válido.',
  }),
});

export const actualizarUsuarioSchema = z.object({
  nombre_completo: z
    .string({ error: 'El nombre completo debe ser una cadena de texto.' })
    .trim()
    .min(1, 'El nombre completo no puede estar vacío.')
    .max(150, 'El nombre completo no debe exceder 150 caracteres.')
    .optional(),
  email: optionalEmailSchema,
});

export const cambiarRolSchema = z.object({
  rol: z.enum(ROL_USUARIO_VALUES, {
    error: 'El rol especificado no es válido.',
  }),
});

export const cambiarEstadoUsuarioSchema = z.object({
  activo: z.boolean({ error: 'El estado activo debe ser un valor booleano.' }),
});

export const resetPasswordSchema = z.object({
  password: passwordStrengthSchema,
});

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

export type ListarUsuariosFilters = z.infer<typeof listarUsuariosQuerySchema>;

export interface UsuariosStore {
  list(
    env: EnvBindings,
    filters: ListarUsuariosFilters,
  ): Promise<{ total: number; rows: UsuarioPublicRecord[] }>;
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

function serializeUsuario(u: UsuarioPublicRecord) {
  return {
    id: u.id,
    username: u.username,
    nombre_completo: u.nombreCompleto,
    email: u.email,
    rol: u.rol,
    activo: u.activo,
    creado_en: u.creadoEn.toISOString(),
    actualizado_en: u.actualizadoEn.toISOString(),
  };
}

export const drizzleUsuariosStore: UsuariosStore = {
  async list(env, filters) {
    return withDb(env, async (db) => {
      const conditions: SQL[] = [];
      if (filters.soloActivos === 'true') {
        conditions.push(eq(usuario.activo, true));
      } else if (filters.soloActivos === 'false') {
        conditions.push(eq(usuario.activo, false));
      }
      if (filters.rol) {
        conditions.push(eq(usuario.rol, filters.rol));
      }
      if (filters.busqueda?.trim()) {
        const pattern = `%${filters.busqueda.trim()}%`;
        conditions.push(
          or(
            ilike(usuario.username, pattern),
            ilike(usuario.nombreCompleto, pattern),
            ilike(usuario.email, pattern),
          )!,
        );
      }

      const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

      const [{ total }] = await db
        .select({ total: sql<number>`count(*)::int` })
        .from(usuario)
        .where(whereClause);

      const baseQuery = db
        .select(publicColumns)
        .from(usuario)
        .where(whereClause)
        .orderBy(asc(usuario.creadoEn));

      const rows =
        filters.limit !== undefined
          ? await baseQuery
              .limit(filters.limit)
              .offset(((filters.page ?? 1) - 1) * filters.limit)
          : await baseQuery;

      return { total: Number(total ?? 0), rows: rows.map(mapPublicRow) };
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
      const [{ total }] = await db
        .select({ total: sql<number>`count(*)::int` })
        .from(usuario)
        .where(
          and(
            eq(usuario.rol, ROLES.ADMINISTRADOR_PROPIETARIO),
            eq(usuario.activo, true),
          ),
        );
      return Number(total ?? 0);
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

/**
 * Regla de seguridad crítica P0:
 * `ADMINISTRADOR_SECUNDARIO` NO puede crear, modificar, cambiar rol, desactivar
 * ni resetear contraseña de un `ADMINISTRADOR_PROPIETARIO`, ni promover a nadie
 * (ni a sí mismo) a `ADMINISTRADOR_PROPIETARIO` (responde 403).
 */
export function assertNotEscalatingOwnerPrivilege(
  actor: AuthUser,
  options: { targetCurrentRole?: RolUsuario; requestedRole?: RolUsuario },
): void {
  if (actor.rol !== ROLES.ADMINISTRADOR_SECUNDARIO) {
    return;
  }

  if (options.requestedRole === ROLES.ADMINISTRADOR_PROPIETARIO) {
    throw new AppError(
      403,
      'Un Administrador Secundario no tiene permisos para asignar el rol de Administrador Propietario.',
      'PRIVILEGE_ESCALATION_BLOCKED',
    );
  }

  if (options.targetCurrentRole === ROLES.ADMINISTRADOR_PROPIETARIO) {
    throw new AppError(
      403,
      'Un Administrador Secundario no tiene permisos para modificar ni restablecer cuentas de Administrador Propietario.',
      'PRIVILEGE_ESCALATION_BLOCKED',
    );
  }
}

export function createUsuariosRoutes(store: UsuariosStore = drizzleUsuariosStore) {
  const router = new Hono<AppContext>();

  router.use('*', authMiddleware);

  const adminOnly = requireRoles(
    ROLES.ADMINISTRADOR_PROPIETARIO,
    ROLES.ADMINISTRADOR_SECUNDARIO,
  );

  // GET /api/usuarios (solo Propietario y Admin Secundario, con paginación X-Total-Count)
  router.get('/', adminOnly, async (c) => {
    const query = parseQueryParams(c, listarUsuariosQuerySchema);
    const result = await store.list(c.env, query);

    c.header('X-Total-Count', String(result.total));
    if (query.page !== undefined) c.header('X-Page', String(query.page));
    if (query.limit !== undefined) c.header('X-Limit', String(query.limit));

    return c.json(result.rows.map(serializeUsuario));
  });

  // GET /api/usuarios/trabajadores-activos (accesible a TODOS los roles autenticados para selectores en frontend)
  router.get('/trabajadores-activos', async (c) => {
    const workers = await store.listActiveWorkers(c.env);
    return c.json(
      workers.map((w) => ({
        id: w.id,
        username: w.username,
        nombre_completo: w.nombreCompleto,
        rol: w.rol,
        activo: w.activo,
      })),
    );
  });

  // POST /api/usuarios
  router.post('/', adminOnly, async (c) => {
    const actor = c.get('user')!;
    const clientIp = c.get('clientIp') ?? '127.0.0.1';
    const dto = await parseJsonBody(c, crearUsuarioSchema);

    assertNotEscalatingOwnerPrivilege(actor, { requestedRole: dto.rol });

    const exists = await store.existsByUsername(c.env, dto.username);
    if (exists) {
      throw new AppError(
        409,
        `El nombre de usuario '${dto.username}' ya está registrado.`,
        'USERNAME_CONFLICT',
      );
    }

    const passwordHash = await hashPassword(dto.password);
    const created = await store.create(c.env, {
      username: dto.username,
      passwordHash,
      nombreCompleto: dto.nombre_completo,
      email: dto.email ?? null,
      rol: dto.rol,
      actorId: actor.id,
      ipOrigen: clientIp,
    });

    return c.json(serializeUsuario(created), 201);
  });

  // PATCH /api/usuarios/:id
  router.patch('/:id', adminOnly, async (c) => {
    const id = parseUuidParam(c.req.param('id'));
    const actor = c.get('user')!;
    const clientIp = c.get('clientIp') ?? '127.0.0.1';
    const dto = await parseJsonBody(c, actualizarUsuarioSchema);

    const target = await store.findById(c.env, id);
    if (!target) {
      throw new AppError(404, `Usuario con ID '${id}' no encontrado.`, 'USER_NOT_FOUND');
    }

    assertNotEscalatingOwnerPrivilege(actor, { targetCurrentRole: target.rol });

    const updated = await store.updateProfile(c.env, {
      id,
      nombreCompleto: dto.nombre_completo ?? target.nombreCompleto,
      email: dto.email !== undefined ? dto.email : target.email,
      anterior: target,
      actorId: actor.id,
      ipOrigen: clientIp,
    });

    await invalidateUserSessionCache(c.env, id);
    return c.json(serializeUsuario(updated));
  });

  // PATCH /api/usuarios/:id/rol
  router.patch('/:id/rol', adminOnly, async (c) => {
    const id = parseUuidParam(c.req.param('id'));
    const actor = c.get('user')!;
    const clientIp = c.get('clientIp') ?? '127.0.0.1';
    const dto = await parseJsonBody(c, cambiarRolSchema);

    // Verificar escalada hacia ADMINISTRADOR_PROPIETARIO antes incluso de ir a BD
    assertNotEscalatingOwnerPrivilege(actor, { requestedRole: dto.rol });

    const target = await store.findById(c.env, id);
    if (!target) {
      throw new AppError(404, `Usuario con ID '${id}' no encontrado.`, 'USER_NOT_FOUND');
    }

    assertNotEscalatingOwnerPrivilege(actor, {
      targetCurrentRole: target.rol,
      requestedRole: dto.rol,
    });

    if (
      target.rol === ROLES.ADMINISTRADOR_PROPIETARIO &&
      dto.rol !== ROLES.ADMINISTRADOR_PROPIETARIO &&
      target.activo
    ) {
      const totalPropietariosActivos = await store.countActiveOwners(c.env);
      if (totalPropietariosActivos <= 1) {
        throw new AppError(
          400,
          'No se puede cambiar el rol del único Administrador Propietario activo del sistema.',
          'LAST_OWNER_PROTECTED',
        );
      }
    }

    const updated = await store.updateRole(c.env, {
      id,
      nuevoRol: dto.rol,
      rolAnterior: target.rol,
      actorId: actor.id,
      ipOrigen: clientIp,
    });

    await invalidateUserSessionCache(c.env, id);
    return c.json(serializeUsuario(updated));
  });

  // PATCH /api/usuarios/:id/estado
  router.patch('/:id/estado', adminOnly, async (c) => {
    const id = parseUuidParam(c.req.param('id'));
    const actor = c.get('user')!;
    const clientIp = c.get('clientIp') ?? '127.0.0.1';
    const dto = await parseJsonBody(c, cambiarEstadoUsuarioSchema);

    if (actor.id === id && dto.activo === false) {
      throw new AppError(
        400,
        'No puede desactivar su propia cuenta mientras tiene una sesión activa.',
        'SELF_DEACTIVATION_BLOCKED',
      );
    }

    const target = await store.findById(c.env, id);
    if (!target) {
      throw new AppError(404, `Usuario con ID '${id}' no encontrado.`, 'USER_NOT_FOUND');
    }

    assertNotEscalatingOwnerPrivilege(actor, { targetCurrentRole: target.rol });

    if (
      target.rol === ROLES.ADMINISTRADOR_PROPIETARIO &&
      dto.activo === false &&
      target.activo
    ) {
      const totalPropietariosActivos = await store.countActiveOwners(c.env);
      if (totalPropietariosActivos <= 1) {
        throw new AppError(
          400,
          'No se puede desactivar al único Administrador Propietario activo del sistema.',
          'LAST_OWNER_PROTECTED',
        );
      }
    }

    const updated = await store.updateStatus(c.env, {
      id,
      activo: dto.activo,
      activoAnterior: target.activo,
      actorId: actor.id,
      ipOrigen: clientIp,
    });

    // Borrar user_tv:<id> de AGRO_KV para revocar sesiones activas de inmediato
    await invalidateUserSessionCache(c.env, id);
    return c.json(serializeUsuario(updated));
  });

  // POST /api/usuarios/:id/reset-password
  router.post('/:id/reset-password', adminOnly, async (c) => {
    const id = parseUuidParam(c.req.param('id'));
    const actor = c.get('user')!;
    const clientIp = c.get('clientIp') ?? '127.0.0.1';
    const dto = await parseJsonBody(c, resetPasswordSchema);

    const target = await store.findById(c.env, id);
    if (!target) {
      throw new AppError(404, `Usuario con ID '${id}' no encontrado.`, 'USER_NOT_FOUND');
    }

    assertNotEscalatingOwnerPrivilege(actor, { targetCurrentRole: target.rol });

    const passwordHash = await hashPassword(dto.password);
    await store.resetPassword(c.env, {
      id,
      passwordHash,
      actorId: actor.id,
      actorUsername: actor.username,
      ipOrigen: clientIp,
    });

    // Borrar user_tv:<id> de AGRO_KV para revocar sesiones activas de inmediato
    await invalidateUserSessionCache(c.env, id);

    return c.json({
      mensaje: `Contraseña para el usuario '${target.username}' restablecida exitosamente.`,
    });
  });

  return router;
}

export const usuariosRoutes = createUsuariosRoutes();
