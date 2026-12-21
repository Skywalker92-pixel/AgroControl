import { Hono } from 'hono';
import { authMiddleware, requireRoles } from '../../middleware/auth';
import { AppError } from '../../middleware/error-handler';
import { parseQueryParams } from '../../middleware/validate';
import { ROLES, type AppContext } from '../../types/env';
import {
  drizzleAuditoriaRepository,
  type AuditoriaRepository,
} from './auditoria.repository';
import { consultarAuditoriaQuerySchema } from './auditoria.schemas';

export function createAuditoriaRoutes(
  repo: AuditoriaRepository = drizzleAuditoriaRepository,
) {
  const router = new Hono<AppContext>();

  router.use(
    '*',
    authMiddleware,
    requireRoles(
      ROLES.ADMINISTRADOR_PROPIETARIO,
      ROLES.ADMINISTRADOR_SECUNDARIO,
    ),
  );

  /**
   * GET /api/auditoria
   * Consulta paginada e inmutable de la bitácora del sistema (RF-124).
   */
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

    const { total, items } = await repo.queryPage(c.env, filters);
    const totalPages = Math.max(1, Math.ceil(total / filters.limit));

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
