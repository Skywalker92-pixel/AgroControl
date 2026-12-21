import { Hono, type Context } from 'hono';
import { authMiddleware, requireRoles } from '../../middleware/auth';
import { AppError } from '../../middleware/error-handler';
import {
  parseJsonBody,
  parseQueryParams,
  parseUuidParam,
} from '../../middleware/validate';
import { ROLES, type AppContext } from '../../types/env';
import {
  drizzleAlmacenesRepository,
  type AlmacenesRepository,
  type UbicacionRecord,
} from './almacenes.repository';
import {
  actualizarUbicacionSchema,
  crearUbicacionSchema,
  listarAlmacenesQuerySchema,
} from './almacenes.schemas';

function serializeUbicacion(u: UbicacionRecord) {
  return {
    id: u.id,
    tipo: u.tipo,
    padre_id: u.padreId,
    codigo: u.codigo,
    nombre: u.nombre,
    vehiculo_id: u.vehiculoId,
    trabajador_id: u.trabajadorId,
    activo: u.activo,
    creado_en: u.creadoEn.toISOString(),
    actualizado_en: u.actualizadoEn.toISOString(),
    ...(u.padre !== undefined ? { ubicacion: u.padre } : {}),
    ...(u.hijos !== undefined
      ? {
          other_ubicacion: u.hijos.map((h) => ({
            id: h.id,
            codigo: h.codigo,
            nombre: h.nombre,
            tipo: h.tipo,
          })),
        }
      : {}),
  };
}

export function createAlmacenesRoutes(
  repo: AlmacenesRepository = drizzleAlmacenesRepository,
) {
  const router = new Hono<AppContext>();

  router.use('*', authMiddleware);

  /**
   * GET /api/almacenes
   */
  router.get('/', async (c) => {
    const query = parseQueryParams(c, listarAlmacenesQuerySchema);
    const items = await repo.list(c.env, {
      tipo: query.tipo,
      padreId: query.padreId ?? query.padre_id,
      soloActivos: query.soloActivos === 'true',
    });

    return c.json(items.map(serializeUbicacion));
  });

  /**
   * GET /api/almacenes/:id
   */
  router.get('/:id', async (c) => {
    const id = parseUuidParam(c.req.param('id'));
    const found = await repo.findById(c.env, id);
    if (!found) {
      throw new AppError(404, `Ubicación con ID '${id}' no encontrada.`, 'UBICACION_NOT_FOUND');
    }

    return c.json(serializeUbicacion(found));
  });

  /**
   * POST /api/almacenes
   */
  router.post(
    '/',
    requireRoles(
      ROLES.ADMINISTRADOR_PROPIETARIO,
      ROLES.ADMINISTRADOR_SECUNDARIO,
      ROLES.OPERADOR_ALMACEN,
    ),
    async (c) => {
      const actor = c.get('user')!;
      const clientIp = c.get('clientIp') ?? '127.0.0.1';
      const dto = await parseJsonBody(c, crearUbicacionSchema);

      let padreSummary = null;
      if (dto.tipo === 'ZONA') {
        if (!dto.padre_id) {
          throw new AppError(
            400,
            'Una ZONA debe pertenecer obligatoriamente a un ALMACEN padre.',
            'INVALID_UBICACION_HIERARCHY',
          );
        }
        const padre = await repo.findById(c.env, dto.padre_id);
        if (!padre) {
          throw new AppError(
            404,
            `El almacén padre con ID '${dto.padre_id}' no existe.`,
            'PARENT_ALMACEN_NOT_FOUND',
          );
        }
        if (padre.tipo !== 'ALMACEN') {
          throw new AppError(
            400,
            'La ubicación padre de una ZONA debe ser de tipo ALMACEN.',
            'INVALID_UBICACION_HIERARCHY',
          );
        }
        padreSummary = {
          id: padre.id,
          codigo: padre.codigo,
          nombre: padre.nombre,
          tipo: padre.tipo,
          activo: padre.activo,
        };
      } else if (dto.tipo === 'ALMACEN' && dto.padre_id) {
        throw new AppError(
          400,
          'Un ALMACEN principal no debe tener ubicación padre.',
          'INVALID_UBICACION_HIERARCHY',
        );
      }

      const codigoNorm = dto.codigo.trim().toUpperCase();
      const duplicate = await repo.findByCodigo(c.env, codigoNorm);
      if (duplicate) {
        throw new AppError(
          409,
          `Ya existe una ubicación con el código '${codigoNorm}'.`,
          'UBICACION_CODE_CONFLICT',
        );
      }

      const created = await repo.create(c.env, {
        tipo: dto.tipo,
        codigo: codigoNorm,
        nombre: dto.nombre.trim(),
        padreId: dto.tipo === 'ZONA' ? dto.padre_id ?? null : null,
        actorId: actor.id,
        ipOrigen: clientIp,
      });

      return c.json(
        serializeUbicacion({
          ...created,
          padre: padreSummary,
        }),
        201,
      );
    },
  );

  /**
   * PUT (y PATCH) /api/almacenes/:id
   */
  const updateHandler = async (c: Context<AppContext>) => {
    const id = parseUuidParam(c.req.param('id'));
    const actor = c.get('user')!;
    const clientIp = c.get('clientIp') ?? '127.0.0.1';
    const dto = await parseJsonBody(c, actualizarUbicacionSchema);

    const actual = await repo.findById(c.env, id);
    if (!actual) {
      throw new AppError(404, `Ubicación con ID '${id}' no encontrada.`, 'UBICACION_NOT_FOUND');
    }

    const nextCodigo = dto.codigo ? dto.codigo.trim().toUpperCase() : actual.codigo;
    if (dto.codigo) {
      const duplicate = await repo.findByCodigo(c.env, nextCodigo, id);
      if (duplicate) {
        throw new AppError(
          409,
          `Ya existe otra ubicación con el código '${nextCodigo}'.`,
          'UBICACION_CODE_CONFLICT',
        );
      }
    }

    let nextPadreId = actual.padreId;
    if (dto.padre_id !== undefined) {
      if (actual.tipo === 'ALMACEN' && dto.padre_id !== null) {
        throw new AppError(
          400,
          'Un ALMACEN principal no puede asignarse dentro de otra ubicación.',
          'INVALID_UBICACION_HIERARCHY',
        );
      }
      if (dto.padre_id === id) {
        throw new AppError(
          400,
          'Una ubicación no puede ser su propia ubicación padre.',
          'INVALID_UBICACION_HIERARCHY',
        );
      }
      if (dto.padre_id) {
        const padre = await repo.findById(c.env, dto.padre_id);
        if (!padre || padre.tipo !== 'ALMACEN') {
          throw new AppError(
            400,
            'La ubicación padre debe ser un ALMACEN válido.',
            'INVALID_UBICACION_HIERARCHY',
          );
        }
      } else if (actual.tipo === 'ZONA') {
        throw new AppError(
          400,
          'Una ZONA requiere mantener un ALMACEN padre válido.',
          'INVALID_UBICACION_HIERARCHY',
        );
      }
      nextPadreId = dto.padre_id;
    }

    const updated = await repo.update(c.env, {
      id,
      codigo: nextCodigo,
      nombre: dto.nombre ? dto.nombre.trim() : actual.nombre,
      padreId: nextPadreId,
      activo: dto.activo !== undefined ? dto.activo : actual.activo,
      anterior: actual,
      actorId: actor.id,
      ipOrigen: clientIp,
    });

    return c.json(serializeUbicacion(updated));
  };

  const adminOnly = requireRoles(
    ROLES.ADMINISTRADOR_PROPIETARIO,
    ROLES.ADMINISTRADOR_SECUNDARIO,
  );

  router.put('/:id', adminOnly, updateHandler);
  router.patch('/:id', adminOnly, updateHandler);

  return router;
}
