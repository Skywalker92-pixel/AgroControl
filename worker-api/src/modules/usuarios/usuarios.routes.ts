import { Hono } from 'hono';
import * as bcrypt from 'bcryptjs';
import {
  authMiddleware,
  cacheUserSession,
  invalidateUserSessionCache,
  requireRoles,
} from '../../middleware/auth';
import { AppError } from '../../middleware/error-handler';
import { parseJsonBody, parseUuidParam } from '../../middleware/validate';
import { ROLES, type AppContext, type AuthUser, type RolUsuario } from '../../types/env';
import {
  drizzleUsuariosRepository,
  type UsuarioPublicRecord,
  type UsuariosRepository,
} from './usuarios.repository';
import {
  actualizarUsuarioSchema,
  cambiarEstadoUsuarioSchema,
  cambiarRolSchema,
  crearUsuarioSchema,
  resetPasswordSchema,
} from './usuarios.schemas';

function toAuthUser(u: UsuarioPublicRecord): AuthUser {
  return {
    id: u.id,
    username: u.username,
    nombre_completo: u.nombreCompleto,
    rol: u.rol,
    token_version: u.tokenVersion,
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

/**
 * Protección estricta contra escalada de privilegios (Hallazgo P0 Auditoría):
 * Un ADMINISTRADOR_SECUNDARIO jamás puede:
 * 1) Crear cuentas con rol ADMINISTRADOR_PROPIETARIO.
 * 2) Asignar/promover a nadie (incluido él mismo) a ADMINISTRADOR_PROPIETARIO.
 * 3) Editar, cambiar rol, desactivar o resetear contraseña de un ADMINISTRADOR_PROPIETARIO.
 */
function assertNotEscalatingOwnerPrivilege(
  actor: AuthUser,
  options: { targetCurrentRole?: RolUsuario; requestedRole?: RolUsuario },
): void {
  if (actor.rol !== ROLES.ADMINISTRADOR_SECUNDARIO) {
    return;
  }

  if (options.targetCurrentRole === ROLES.ADMINISTRADOR_PROPIETARIO) {
    throw new AppError(
      403,
      'Un Administrador Secundario no tiene permisos para modificar ni restablecer cuentas de Administrador Propietario.',
      'PRIVILEGE_ESCALATION_BLOCKED',
    );
  }

  if (options.requestedRole === ROLES.ADMINISTRADOR_PROPIETARIO) {
    throw new AppError(
      403,
      'Un Administrador Secundario no tiene permisos para asignar el rol de Administrador Propietario.',
      'PRIVILEGE_ESCALATION_BLOCKED',
    );
  }
}

export function createUsuariosRoutes(repo: UsuariosRepository = drizzleUsuariosRepository) {
  const router = new Hono<AppContext>();

  router.use('*', authMiddleware);

  const adminOnly = requireRoles(
    ROLES.ADMINISTRADOR_PROPIETARIO,
    ROLES.ADMINISTRADOR_SECUNDARIO,
  );

  /**
   * GET /api/usuarios
   */
  router.get('/', adminOnly, async (c) => {
    const items = await repo.listAll(c.env);
    return c.json(items.map(serializeUsuario));
  });

  /**
   * GET /api/usuarios/trabajadores-activos
   */
  router.get(
    '/trabajadores-activos',
    requireRoles(
      ROLES.ADMINISTRADOR_PROPIETARIO,
      ROLES.ADMINISTRADOR_SECUNDARIO,
      ROLES.OPERADOR_ALMACEN,
    ),
    async (c) => {
      const workers = await repo.listActiveWorkers(c.env);
      return c.json(
        workers.map((w) => ({
          id: w.id,
          username: w.username,
          nombre_completo: w.nombreCompleto,
          rol: w.rol,
          activo: w.activo,
        })),
      );
    },
  );

  /**
   * POST /api/usuarios
   */
  router.post('/', adminOnly, async (c) => {
    const actor = c.get('user')!;
    const clientIp = c.get('clientIp') ?? '127.0.0.1';
    const dto = await parseJsonBody(c, crearUsuarioSchema);

    assertNotEscalatingOwnerPrivilege(actor, { requestedRole: dto.rol });

    const exists = await repo.existsByUsername(c.env, dto.username);
    if (exists) {
      throw new AppError(
        409,
        `El nombre de usuario '${dto.username}' ya está registrado.`,
        'USERNAME_CONFLICT',
      );
    }

    const passwordHash = await bcrypt.hash(dto.password, 10);
    const created = await repo.create(c.env, {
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

  /**
   * PATCH /api/usuarios/:id
   */
  router.patch('/:id', adminOnly, async (c) => {
    const id = parseUuidParam(c.req.param('id'));
    const actor = c.get('user')!;
    const clientIp = c.get('clientIp') ?? '127.0.0.1';
    const dto = await parseJsonBody(c, actualizarUsuarioSchema);

    const target = await repo.findById(c.env, id);
    if (!target) {
      throw new AppError(404, `Usuario con ID '${id}' no encontrado.`, 'USER_NOT_FOUND');
    }

    assertNotEscalatingOwnerPrivilege(actor, { targetCurrentRole: target.rol });

    const updated = await repo.updateProfile(c.env, {
      id,
      nombreCompleto: dto.nombre_completo ?? target.nombreCompleto,
      email: dto.email !== undefined ? dto.email : target.email,
      anterior: target,
      actorId: actor.id,
      ipOrigen: clientIp,
    });

    await invalidateUserSessionCache(c.env, id);
    await cacheUserSession(c.env, toAuthUser(updated), updated.activo);
    return c.json(serializeUsuario(updated));
  });

  /**
   * PATCH /api/usuarios/:id/rol
   */
  router.patch('/:id/rol', adminOnly, async (c) => {
    const id = parseUuidParam(c.req.param('id'));
    const actor = c.get('user')!;
    const clientIp = c.get('clientIp') ?? '127.0.0.1';
    const dto = await parseJsonBody(c, cambiarRolSchema);

    const target = await repo.findById(c.env, id);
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
      const totalPropietariosActivos = await repo.countActiveOwners(c.env);
      if (totalPropietariosActivos <= 1) {
        throw new AppError(
          400,
          'No se puede cambiar el rol del único Administrador Propietario activo del sistema.',
          'LAST_OWNER_PROTECTED',
        );
      }
    }

    const updated = await repo.updateRole(c.env, {
      id,
      nuevoRol: dto.rol,
      rolAnterior: target.rol,
      actorId: actor.id,
      ipOrigen: clientIp,
    });

    await invalidateUserSessionCache(c.env, id);
    await cacheUserSession(c.env, toAuthUser(updated), updated.activo);
    return c.json(serializeUsuario(updated));
  });

  /**
   * PATCH /api/usuarios/:id/estado
   */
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

    const target = await repo.findById(c.env, id);
    if (!target) {
      throw new AppError(404, `Usuario con ID '${id}' no encontrado.`, 'USER_NOT_FOUND');
    }

    assertNotEscalatingOwnerPrivilege(actor, { targetCurrentRole: target.rol });

    if (
      target.rol === ROLES.ADMINISTRADOR_PROPIETARIO &&
      dto.activo === false &&
      target.activo
    ) {
      const totalPropietariosActivos = await repo.countActiveOwners(c.env);
      if (totalPropietariosActivos <= 1) {
        throw new AppError(
          400,
          'No se puede desactivar al único Administrador Propietario activo del sistema.',
          'LAST_OWNER_PROTECTED',
        );
      }
    }

    const updated = await repo.updateStatus(c.env, {
      id,
      activo: dto.activo,
      activoAnterior: target.activo,
      actorId: actor.id,
      ipOrigen: clientIp,
    });

    await invalidateUserSessionCache(c.env, id);
    await cacheUserSession(c.env, toAuthUser(updated), updated.activo);
    return c.json(serializeUsuario(updated));
  });

  /**
   * POST /api/usuarios/:id/reset-password
   */
  router.post('/:id/reset-password', adminOnly, async (c) => {
    const id = parseUuidParam(c.req.param('id'));
    const actor = c.get('user')!;
    const clientIp = c.get('clientIp') ?? '127.0.0.1';
    const dto = await parseJsonBody(c, resetPasswordSchema);

    const target = await repo.findById(c.env, id);
    if (!target) {
      throw new AppError(404, `Usuario con ID '${id}' no encontrado.`, 'USER_NOT_FOUND');
    }

    assertNotEscalatingOwnerPrivilege(actor, { targetCurrentRole: target.rol });

    const passwordHash = await bcrypt.hash(dto.password, 10);
    const updated = await repo.resetPassword(c.env, {
      id,
      passwordHash,
      actorId: actor.id,
      actorUsername: actor.username,
      ipOrigen: clientIp,
    });

    await invalidateUserSessionCache(c.env, id);
    await cacheUserSession(c.env, toAuthUser(updated), updated.activo);

    return c.json({
      mensaje: `Contraseña para el usuario '${target.username}' restablecida exitosamente.`,
    });
  });

  return router;
}
