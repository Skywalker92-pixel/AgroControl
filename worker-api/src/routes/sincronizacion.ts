import { Hono } from 'hono';
import { z } from 'zod';
import { and, asc, desc, eq, gt, ilike, inArray, or } from 'drizzle-orm';
import { withDb } from '../db/client';
import {
  cargaDetalle,
  cargaDistribucion,
  categoria,
  cliente,
  dispositivoMovil,
  listaPrecio,
  precioProducto,
  presentacion,
  producto,
  stockSaldo,
  ubicacion,
  usuario,
  vehiculo,
} from '../db/schema';
import { authMiddleware, requireRoles } from '../middleware/auth';
import { AppError } from '../middleware/error-handler';
import {
  parseJsonBody,
  parseQueryParams,
  parseUuidParam,
  uuidCustomSchema,
} from '../middleware/validate';
import { registrarAuditoria } from '../lib/auditoria';
import { ROLES, type AppContext } from '../types/env';

export const MIN_APP_VERSION = '1.0.0';

export function compararVersionesSemver(v1: string, v2: string): number {
  const parse = (v: string) =>
    v
      .split('-')[0]
      .replace(/[^0-9.]/g, '')
      .split('.')
      .map((n) => Number(n) || 0);

  const p1 = parse(v1);
  const p2 = parse(v2);

  const len = Math.max(p1.length, p2.length);
  for (let i = 0; i < len; i++) {
    const a = p1[i] ?? 0;
    const b = p2[i] ?? 0;
    if (a < b) return -1;
    if (a > b) return 1;
  }
  return 0;
}

export const registrarDispositivoSchema = z.object({
  codigo_dispositivo: z
    .string()
    .trim()
    .min(3, 'El código de dispositivo debe tener al menos 3 caracteres.')
    .max(50, 'El código de dispositivo no puede exceder 50 caracteres.'),
  modelo: z.string().trim().max(100).optional(),
  sistema_operativo: z.string().trim().max(50).optional(),
  version_app: z.string().trim().max(20).optional(),
  trabajador_id: uuidCustomSchema.optional(),
  activo: z.boolean().optional(),
  autorizado: z.boolean().optional(),
});

export const listarDispositivosQuerySchema = z.object({
  estado: z.enum(['TODOS', 'PENDIENTE', 'AUTORIZADO', 'INACTIVO']).optional(),
  busqueda: z.string().trim().max(100).optional(),
});

export const actualizarEstadoDispositivoSchema = z.object({
  activo: z.boolean({ message: 'El campo activo debe ser booleano.' }),
});

const isoDateStringSchema = z
  .string()
  .trim()
  .refine((val) => !Number.isNaN(Date.parse(val)), {
    message: 'La fecha de sincronización debe ser una cadena ISO 8601 válida.',
  });

export const sincronizacionPullQuerySchema = z.object({
  ultima_sincronizacion: isoDateStringSchema.optional(),
  desde: isoDateStringSchema.optional(),
  dispositivo_id: uuidCustomSchema.optional(),
  codigo_dispositivo: z.string().trim().max(50).optional(),
});

interface UsuarioResumenRow {
  id: string;
  nombreCompleto: string;
  username: string;
  rol: string;
}

function formatDispositivoRow(
  dev: typeof dispositivoMovil.$inferSelect,
  usr: UsuarioResumenRow | null,
) {
  return {
    id: dev.id,
    codigo_dispositivo: dev.codigoDispositivo,
    modelo: dev.modelo,
    sistema_operativo: dev.sistemaOperativo,
    version_app: dev.versionApp,
    trabajador_id: dev.trabajadorId,
    activo: dev.activo,
    autorizado: dev.autorizado,
    ultima_sincronizacion: dev.ultimaSincronizacion,
    creado_en: dev.creadoEn,
    actualizado_en: dev.actualizadoEn,
    usuario: usr
      ? {
          id: usr.id,
          nombre_completo: usr.nombreCompleto,
          username: usr.username,
          rol: usr.rol,
        }
      : null,
  };
}

function esAdministrador(rol: string): boolean {
  return (
    rol === ROLES.ADMINISTRADOR_PROPIETARIO ||
    rol === ROLES.ADMINISTRADOR_SECUNDARIO
  );
}

export const sincronizacionRoutes = new Hono<AppContext>();

sincronizacionRoutes.use('*', authMiddleware);

// =============================================================================
// 1. GESTIÓN DE DISPOSITIVOS MÓVILES (RF-72 / OBS-SEC-02 / OBS-MOB-01)
// =============================================================================

// POST /api/sync/dispositivos/registrar
sincronizacionRoutes.post(
  '/dispositivos/registrar',
  requireRoles(
    ROLES.ADMINISTRADOR_PROPIETARIO,
    ROLES.ADMINISTRADOR_SECUNDARIO,
    ROLES.OPERADOR_ALMACEN,
    ROLES.VENDEDOR,
  ),
  async (c) => {
    const dto = await parseJsonBody(c, registrarDispositivoSchema);
    const user = c.get('user')!;
    const ipOrigen = c.get('clientIp');
    const esAdmin = esAdministrador(user.rol);

    // Un no-admin jamás puede asignar dispositivos a terceros
    const trabajadorAsignadoId = esAdmin
      ? dto.trabajador_id ?? user.id
      : user.id;

    const resultado = await withDb(c.env, async (db) => {
      return db.transaction(async (tx) => {
        const [trabajador] = await tx
          .select({
            id: usuario.id,
            nombreCompleto: usuario.nombreCompleto,
            username: usuario.username,
            rol: usuario.rol,
            activo: usuario.activo,
          })
          .from(usuario)
          .where(eq(usuario.id, trabajadorAsignadoId))
          .limit(1);

        if (!trabajador || !trabajador.activo) {
          throw new AppError(
            400,
            'El trabajador asignado al dispositivo no existe o está inactivo.',
            'INVALID_WORKER',
          );
        }

        const [existente] = await tx
          .select()
          .from(dispositivoMovil)
          .where(eq(dispositivoMovil.codigoDispositivo, dto.codigo_dispositivo))
          .limit(1);

        if (existente) {
          if (!esAdmin && existente.trabajadorId !== user.id) {
            throw new AppError(
              403,
              'No está autorizado para modificar un terminal móvil asignado a otro trabajador.',
              'FORBIDDEN_DEVICE_MODIFICATION',
            );
          }

          // Solo administradores pueden alterar autorizado, activo o trabajador_id
          const autorizadoFinal = esAdmin
            ? (dto.autorizado ?? existente.autorizado)
            : existente.autorizado;

          const activoFinal = esAdmin
            ? (dto.activo ?? existente.activo)
            : existente.activo;

          const trabajadorFinalId =
            esAdmin && dto.trabajador_id
              ? dto.trabajador_id
              : existente.trabajadorId;

          const [actualizado] = await tx
            .update(dispositivoMovil)
            .set({
              modelo: dto.modelo || existente.modelo,
              sistemaOperativo:
                dto.sistema_operativo || existente.sistemaOperativo,
              versionApp: dto.version_app || existente.versionApp,
              trabajadorId: trabajadorFinalId,
              activo: activoFinal,
              autorizado: autorizadoFinal,
              actualizadoEn: new Date(),
            })
            .where(eq(dispositivoMovil.id, existente.id))
            .returning();

          let trabajadorFinalRow: UsuarioResumenRow | null = null;
          if (trabajadorFinalId) {
            if (trabajadorFinalId === trabajador.id) {
              trabajadorFinalRow = trabajador;
            } else {
              const [found] = await tx
                .select({
                  id: usuario.id,
                  nombreCompleto: usuario.nombreCompleto,
                  username: usuario.username,
                  rol: usuario.rol,
                })
                .from(usuario)
                .where(eq(usuario.id, trabajadorFinalId))
                .limit(1);
              trabajadorFinalRow = found ?? null;
            }
          }

          await registrarAuditoria(tx, {
            entidad: 'dispositivo_movil',
            registroId: actualizado.id,
            accion: 'UPDATE',
            usuarioId: user.id,
            dispositivoId: actualizado.id,
            ipOrigen,
            valorAnterior: {
              codigo_dispositivo: existente.codigoDispositivo,
              modelo: existente.modelo,
              version_app: existente.versionApp,
              trabajador_id: existente.trabajadorId,
              activo: existente.activo,
              autorizado: existente.autorizado,
            },
            valorNuevo: {
              codigo_dispositivo: actualizado.codigoDispositivo,
              modelo: actualizado.modelo,
              version_app: actualizado.versionApp,
              trabajador_id: actualizado.trabajadorId,
              activo: actualizado.activo,
              autorizado: actualizado.autorizado,
            },
          });

          return {
            mensaje: actualizado.autorizado
              ? 'Dispositivo móvil actualizado exitosamente.'
              : 'Dispositivo móvil actualizado en estado pendiente de aprobación.',
            dispositivo: formatDispositivoRow(actualizado, trabajadorFinalRow),
          };
        }

        // Nuevo registro: no-admin queda pendiente (autorizado: false, activo: true)
        const nuevoAutorizado = esAdmin ? (dto.autorizado ?? true) : false;
        const nuevoActivo = esAdmin ? (dto.activo ?? true) : true;

        const [nuevo] = await tx
          .insert(dispositivoMovil)
          .values({
            codigoDispositivo: dto.codigo_dispositivo,
            modelo: dto.modelo || 'Genérico',
            sistemaOperativo: dto.sistema_operativo || 'Android',
            versionApp: dto.version_app || '1.0.0',
            trabajadorId: trabajadorAsignadoId,
            activo: nuevoActivo,
            autorizado: nuevoAutorizado,
          })
          .returning();

        await registrarAuditoria(tx, {
          entidad: 'dispositivo_movil',
          registroId: nuevo.id,
          accion: 'INSERT',
          usuarioId: user.id,
          dispositivoId: nuevo.id,
          ipOrigen,
          valorNuevo: {
            codigo_dispositivo: nuevo.codigoDispositivo,
            modelo: nuevo.modelo,
            version_app: nuevo.versionApp,
            trabajador_id: nuevo.trabajadorId,
            activo: nuevo.activo,
            autorizado: nuevo.autorizado,
          },
        });

        return {
          mensaje: nuevo.autorizado
            ? 'Dispositivo móvil registrado y autorizado exitosamente.'
            : 'Dispositivo móvil registrado en estado pendiente de aprobación.',
          dispositivo: formatDispositivoRow(nuevo, trabajador),
        };
      });
    });

    return c.json(resultado, 201);
  },
);

// GET /api/sync/dispositivos
sincronizacionRoutes.get(
  '/dispositivos',
  requireRoles(ROLES.ADMINISTRADOR_PROPIETARIO, ROLES.ADMINISTRADOR_SECUNDARIO),
  async (c) => {
    const query = parseQueryParams(c, listarDispositivosQuerySchema);
    const busqueda = query.busqueda?.trim();

    const rows = await withDb(c.env, async (db) => {
      const conditions = [];

      if (query.estado === 'PENDIENTE') {
        conditions.push(
          eq(dispositivoMovil.autorizado, false),
          eq(dispositivoMovil.activo, true),
        );
      } else if (query.estado === 'AUTORIZADO') {
        conditions.push(
          eq(dispositivoMovil.autorizado, true),
          eq(dispositivoMovil.activo, true),
        );
      } else if (query.estado === 'INACTIVO') {
        conditions.push(eq(dispositivoMovil.activo, false));
      }

      if (busqueda) {
        const pattern = `%${busqueda}%`;
        conditions.push(
          or(
            ilike(dispositivoMovil.codigoDispositivo, pattern),
            ilike(dispositivoMovil.modelo, pattern),
            ilike(usuario.nombreCompleto, pattern),
          ),
        );
      }

      const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

      const results = await db
        .select({
          dispositivo: dispositivoMovil,
          usuario: {
            id: usuario.id,
            nombreCompleto: usuario.nombreCompleto,
            username: usuario.username,
            rol: usuario.rol,
          },
        })
        .from(dispositivoMovil)
        .leftJoin(usuario, eq(dispositivoMovil.trabajadorId, usuario.id))
        .where(whereClause)
        .orderBy(desc(dispositivoMovil.creadoEn));

      return results.map((r) =>
        formatDispositivoRow(r.dispositivo, r.usuario?.id ? r.usuario : null),
      );
    });

    return c.json(rows);
  },
);

// PATCH /api/sync/dispositivos/:id/estado
sincronizacionRoutes.patch(
  '/dispositivos/:id/estado',
  requireRoles(ROLES.ADMINISTRADOR_PROPIETARIO, ROLES.ADMINISTRADOR_SECUNDARIO),
  async (c) => {
    const id = parseUuidParam(c.req.param('id'));
    const dto = await parseJsonBody(c, actualizarEstadoDispositivoSchema);
    const user = c.get('user')!;
    const ipOrigen = c.get('clientIp');

    const resultado = await withDb(c.env, async (db) => {
      return db.transaction(async (tx) => {
        const [existente] = await tx
          .select()
          .from(dispositivoMovil)
          .where(eq(dispositivoMovil.id, id))
          .limit(1);

        if (!existente) {
          throw new AppError(
            404,
            `Dispositivo móvil con ID '${id}' no encontrado.`,
            'DEVICE_NOT_FOUND',
          );
        }

        const [actualizado] = await tx
          .update(dispositivoMovil)
          .set({
            activo: dto.activo,
            actualizadoEn: new Date(),
          })
          .where(eq(dispositivoMovil.id, id))
          .returning();

        let usr: UsuarioResumenRow | null = null;
        if (actualizado.trabajadorId) {
          const [found] = await tx
            .select({
              id: usuario.id,
              nombreCompleto: usuario.nombreCompleto,
              username: usuario.username,
              rol: usuario.rol,
            })
            .from(usuario)
            .where(eq(usuario.id, actualizado.trabajadorId))
            .limit(1);
          usr = found ?? null;
        }

        await registrarAuditoria(tx, {
          entidad: 'dispositivo_movil',
          registroId: actualizado.id,
          accion: 'UPDATE',
          usuarioId: user.id,
          dispositivoId: actualizado.id,
          ipOrigen,
          valorAnterior: { activo: existente.activo, autorizado: existente.autorizado },
          valorNuevo: { activo: actualizado.activo, autorizado: actualizado.autorizado },
        });

        return {
          mensaje: `Dispositivo móvil ${dto.activo ? 'activado' : 'desactivado'} exitosamente.`,
          dispositivo: formatDispositivoRow(actualizado, usr),
        };
      });
    });

    return c.json(resultado);
  },
);

// PATCH /api/sync/dispositivos/:id/autorizar
sincronizacionRoutes.patch(
  '/dispositivos/:id/autorizar',
  requireRoles(ROLES.ADMINISTRADOR_PROPIETARIO, ROLES.ADMINISTRADOR_SECUNDARIO),
  async (c) => {
    const id = parseUuidParam(c.req.param('id'));
    const user = c.get('user')!;
    const ipOrigen = c.get('clientIp');

    const resultado = await withDb(c.env, async (db) => {
      return db.transaction(async (tx) => {
        const [existente] = await tx
          .select()
          .from(dispositivoMovil)
          .where(eq(dispositivoMovil.id, id))
          .limit(1);

        if (!existente) {
          throw new AppError(
            404,
            `Dispositivo móvil con ID '${id}' no encontrado.`,
            'DEVICE_NOT_FOUND',
          );
        }

        const [actualizado] = await tx
          .update(dispositivoMovil)
          .set({
            autorizado: true,
            activo: true,
            actualizadoEn: new Date(),
          })
          .where(eq(dispositivoMovil.id, id))
          .returning();

        let usr: UsuarioResumenRow | null = null;
        if (actualizado.trabajadorId) {
          const [found] = await tx
            .select({
              id: usuario.id,
              nombreCompleto: usuario.nombreCompleto,
              username: usuario.username,
              rol: usuario.rol,
            })
            .from(usuario)
            .where(eq(usuario.id, actualizado.trabajadorId))
            .limit(1);
          usr = found ?? null;
        }

        await registrarAuditoria(tx, {
          entidad: 'dispositivo_movil',
          registroId: actualizado.id,
          accion: 'UPDATE',
          usuarioId: user.id,
          dispositivoId: actualizado.id,
          ipOrigen,
          valorAnterior: { activo: existente.activo, autorizado: existente.autorizado },
          valorNuevo: { activo: actualizado.activo, autorizado: actualizado.autorizado },
        });

        return {
          mensaje: 'Dispositivo móvil autorizado exitosamente.',
          dispositivo: formatDispositivoRow(actualizado, usr),
        };
      });
    });

    return c.json(resultado);
  },
);

// PATCH /api/sync/dispositivos/:id/revocar
sincronizacionRoutes.patch(
  '/dispositivos/:id/revocar',
  requireRoles(ROLES.ADMINISTRADOR_PROPIETARIO, ROLES.ADMINISTRADOR_SECUNDARIO),
  async (c) => {
    const id = parseUuidParam(c.req.param('id'));
    const user = c.get('user')!;
    const ipOrigen = c.get('clientIp');

    const resultado = await withDb(c.env, async (db) => {
      return db.transaction(async (tx) => {
        const [existente] = await tx
          .select()
          .from(dispositivoMovil)
          .where(eq(dispositivoMovil.id, id))
          .limit(1);

        if (!existente) {
          throw new AppError(
            404,
            `Dispositivo móvil con ID '${id}' no encontrado.`,
            'DEVICE_NOT_FOUND',
          );
        }

        const [actualizado] = await tx
          .update(dispositivoMovil)
          .set({
            autorizado: false,
            actualizadoEn: new Date(),
          })
          .where(eq(dispositivoMovil.id, id))
          .returning();

        let usr: UsuarioResumenRow | null = null;
        if (actualizado.trabajadorId) {
          const [found] = await tx
            .select({
              id: usuario.id,
              nombreCompleto: usuario.nombreCompleto,
              username: usuario.username,
              rol: usuario.rol,
            })
            .from(usuario)
            .where(eq(usuario.id, actualizado.trabajadorId))
            .limit(1);
          usr = found ?? null;
        }

        await registrarAuditoria(tx, {
          entidad: 'dispositivo_movil',
          registroId: actualizado.id,
          accion: 'UPDATE',
          usuarioId: user.id,
          dispositivoId: actualizado.id,
          ipOrigen,
          valorAnterior: { activo: existente.activo, autorizado: existente.autorizado },
          valorNuevo: { activo: actualizado.activo, autorizado: actualizado.autorizado },
        });

        return {
          mensaje: 'Autorización de dispositivo móvil revocada exitosamente.',
          dispositivo: formatDispositivoRow(actualizado, usr),
        };
      });
    });

    return c.json(resultado);
  },
);

// =============================================================================
// 2. SINCRONIZACIÓN DESCENDENTE INCREMENTAL (GET /api/sync/pull)
// =============================================================================

sincronizacionRoutes.get(
  '/pull',
  requireRoles(
    ROLES.ADMINISTRADOR_PROPIETARIO,
    ROLES.ADMINISTRADOR_SECUNDARIO,
    ROLES.OPERADOR_ALMACEN,
    ROLES.VENDEDOR,
  ),
  async (c) => {
    const user = c.get('user')!;

    // 1. Validación de versión mínima de app (426 Upgrade Required)
    const appVersionHeader = c.req.header('x-app-version');
    if (appVersionHeader) {
      const versionCliente = appVersionHeader.trim();
      if (compararVersionesSemver(versionCliente, MIN_APP_VERSION) < 0) {
        return c.json(
          {
            statusCode: 426,
            code: 'UPGRADE_REQUIRED',
            error: 'Upgrade Required',
            message: `Versión de aplicación móvil obsoleta (${versionCliente}). Se requiere la versión ${MIN_APP_VERSION} o superior para sincronizar de manera segura.`,
            version_minima: MIN_APP_VERSION,
            version_cliente: versionCliente,
            requestId: c.get('requestId') ?? 'unknown',
          },
          426,
        );
      }
    }

    // 2. Validación de cabecera X-Device-Id (UUID válido)
    const rawDeviceId = c.req.header('x-device-id');
    if (!rawDeviceId || !rawDeviceId.trim()) {
      throw new AppError(400, 'Cabecera X-Device-Id requerida.', 'MISSING_DEVICE_ID');
    }
    const deviceId = parseUuidParam(rawDeviceId, 'X-Device-Id');

    // 3. Validación de query params
    const query = parseQueryParams(c, sincronizacionPullQuerySchema);
    const desdeStr = query.ultima_sincronizacion ?? query.desde;
    const esIncremental = Boolean(desdeStr);
    const desde = desdeStr ? new Date(desdeStr) : new Date(0);
    const timestampServidor = new Date();

    const payload = await withDb(c.env, async (db) => {
      // 4. Verificar dispositivo activo, autorizado y perteneciente al trabajador
      const [dispositivo] = await db
        .select()
        .from(dispositivoMovil)
        .where(eq(dispositivoMovil.id, deviceId))
        .limit(1);

      if (
        !dispositivo ||
        !dispositivo.activo ||
        !dispositivo.autorizado ||
        dispositivo.trabajadorId !== user.id
      ) {
        throw new AppError(
          403,
          'Acceso denegado: El dispositivo móvil no se encuentra registrado, está inactivo, no está autorizado o no pertenece a este trabajador.',
          'DEVICE_UNAUTHORIZED',
        );
      }

      // Actualizar marca de última sincronización del dispositivo autenticado
      await db
        .update(dispositivoMovil)
        .set({ ultimaSincronizacion: timestampServidor })
        .where(eq(dispositivoMovil.id, dispositivo.id));

      // 5. Categorías:
      // - Pull completo: solo activas.
      // - Pull incremental: actualizado_en > desde incluyendo activo=false para que el móvil las retire.
      const categoriasRows = await db
        .select()
        .from(categoria)
        .where(
          esIncremental
            ? gt(categoria.actualizadoEn, desde)
            : eq(categoria.activo, true),
        )
        .orderBy(asc(categoria.nombre));

      const categoriasFormateadas = categoriasRows.map((cat) => ({
        id: cat.id,
        codigo: cat.codigo,
        nombre: cat.nombre,
        descripcion: cat.descripcion,
        activo: cat.activo,
        actualizado_en: cat.actualizadoEn,
      }));

      // 6. Productos (incluyendo registros desactivados en pull incremental)
      const productosRows = await db
        .select({
          producto,
          categoria: {
            id: categoria.id,
            codigo: categoria.codigo,
            nombre: categoria.nombre,
            activo: categoria.activo,
          },
        })
        .from(producto)
        .innerJoin(categoria, eq(producto.categoriaId, categoria.id))
        .where(
          esIncremental
            ? gt(producto.actualizadoEn, desde)
            : eq(producto.activo, true),
        )
        .orderBy(asc(producto.nombre));

      const productoIdsEnRespuesta = productosRows.map((r) => r.producto.id);
      const presentacionesDeProductos =
        productoIdsEnRespuesta.length > 0
          ? await db
              .select()
              .from(presentacion)
              .where(
                esIncremental
                  ? inArray(presentacion.productoId, productoIdsEnRespuesta)
                  : and(
                      inArray(presentacion.productoId, productoIdsEnRespuesta),
                      eq(presentacion.activo, true),
                    ),
              )
          : [];

      const presentacionesPorProducto = new Map<
        string,
        Array<{
          id: string;
          producto_id: string;
          nombre: string;
          factor: number;
          activo: boolean;
          actualizado_en: Date;
        }>
      >();
      for (const pres of presentacionesDeProductos) {
        const list = presentacionesPorProducto.get(pres.productoId) ?? [];
        list.push({
          id: pres.id,
          producto_id: pres.productoId,
          nombre: pres.nombre,
          factor: Number(pres.factor),
          activo: pres.activo,
          actualizado_en: pres.actualizadoEn,
        });
        presentacionesPorProducto.set(pres.productoId, list);
      }

      const productosFormateados = productosRows.map((r) => ({
        id: r.producto.id,
        codigo_interno: r.producto.codigoInterno,
        codigo_barras: r.producto.codigoBarras,
        nombre: r.producto.nombre,
        descripcion: r.producto.descripcion,
        categoria_id: r.producto.categoriaId,
        unidad_base: r.producto.unidadBase,
        stock_minimo: Number(r.producto.stockMinimo),
        activo: r.producto.activo,
        creado_en: r.producto.creadoEn,
        actualizado_en: r.producto.actualizadoEn,
        categoria: r.categoria,
        presentacion: presentacionesPorProducto.get(r.producto.id) ?? [],
      }));

      // 7. Presentaciones (incluyendo desactivadas en pull incremental)
      const presentacionesRows = await db
        .select()
        .from(presentacion)
        .where(
          esIncremental
            ? gt(presentacion.actualizadoEn, desde)
            : eq(presentacion.activo, true),
        );

      const presentacionesFormateadas = presentacionesRows.map((p) => ({
        id: p.id,
        producto_id: p.productoId,
        nombre: p.nombre,
        factor: Number(p.factor),
        activo: p.activo,
        creado_en: p.creadoEn,
        actualizado_en: p.actualizadoEn,
      }));

      // 8. Listas de precios y precios por producto:
      // En pull incremental propagamos listas cuya fila cambió OR que tengan
      // al menos un `precio_producto` con `actualizado_en > desde` (incluso si
      // `lista_precio.actualizado_en` no cambió), incluyendo listas desactivadas.
      let listaIdsConPrecioActualizado: string[] = [];
      if (esIncremental) {
        const preciosModificados = await db
          .select({ listaPrecioId: precioProducto.listaPrecioId })
          .from(precioProducto)
          .where(gt(precioProducto.actualizadoEn, desde));

        listaIdsConPrecioActualizado = Array.from(
          new Set(preciosModificados.map((p) => p.listaPrecioId)),
        );
      }

      const listasWhere = esIncremental
        ? listaIdsConPrecioActualizado.length > 0
          ? or(
              gt(listaPrecio.actualizadoEn, desde),
              inArray(listaPrecio.id, listaIdsConPrecioActualizado),
            )
          : gt(listaPrecio.actualizadoEn, desde)
        : eq(listaPrecio.activo, true);

      const listasRows = await db
        .select()
        .from(listaPrecio)
        .where(listasWhere)
        .orderBy(asc(listaPrecio.nombre));

      const listaIds = listasRows.map((l) => l.id);
      const preciosDeListas =
        listaIds.length > 0
          ? await db
              .select()
              .from(precioProducto)
              .where(inArray(precioProducto.listaPrecioId, listaIds))
          : [];

      const preciosPorLista = new Map<
        string,
        Array<{
          id: string;
          lista_precio_id: string;
          producto_id: string;
          precio: number;
          actualizado_en: Date;
        }>
      >();
      for (const pp of preciosDeListas) {
        const list = preciosPorLista.get(pp.listaPrecioId) ?? [];
        list.push({
          id: pp.id,
          lista_precio_id: pp.listaPrecioId,
          producto_id: pp.productoId,
          precio: Number(pp.precio),
          actualizado_en: pp.actualizadoEn,
        });
        preciosPorLista.set(pp.listaPrecioId, list);
      }

      const listasPreciosFormateadas = listasRows.map((lp) => {
        const precios = preciosPorLista.get(lp.id) ?? [];
        return {
          id: lp.id,
          codigo: lp.codigo,
          nombre: lp.nombre,
          descripcion: lp.descripcion,
          activo: lp.activo,
          creado_en: lp.creadoEn,
          actualizado_en: lp.actualizadoEn,
          precio_producto: precios,
          items: precios,
        };
      });

      // 9. Clientes (incluyendo desactivados en pull incremental)
      const clientesRows = await db
        .select({
          cliente,
          lista: {
            id: listaPrecio.id,
            codigo: listaPrecio.codigo,
            nombre: listaPrecio.nombre,
            activo: listaPrecio.activo,
          },
        })
        .from(cliente)
        .innerJoin(listaPrecio, eq(cliente.listaPrecioId, listaPrecio.id))
        .where(
          esIncremental
            ? gt(cliente.actualizadoEn, desde)
            : eq(cliente.activo, true),
        )
        .orderBy(asc(cliente.razonSocial));

      const clientesFormateados = clientesRows.map((r) => ({
        id: r.cliente.id,
        tipo_documento: r.cliente.tipoDocumento,
        numero_documento: r.cliente.numeroDocumento,
        razon_social: r.cliente.razonSocial,
        direccion: r.cliente.direccion,
        telefono: r.cliente.telefono,
        email: r.cliente.email,
        lista_precio_id: r.cliente.listaPrecioId,
        activo: r.cliente.activo,
        creado_en: r.cliente.creadoEn,
        actualizado_en: r.cliente.actualizadoEn,
        lista_precio: {
          id: r.lista.id,
          codigo: r.lista.codigo,
          nombre: r.lista.nombre,
          activo: r.lista.activo,
        },
      }));

      // 10. Carga de distribución activa del trabajador (estado EN_RUTA)
      // Nota: nunca filtrar por ubicacion.tipo = 'TIENDA_PRINCIPAL' (no existe en el CHECK constraint).
      const [cargaRow] = await db
        .select()
        .from(cargaDistribucion)
        .where(
          and(
            eq(cargaDistribucion.trabajadorId, user.id),
            eq(cargaDistribucion.estado, 'EN_RUTA'),
          ),
        )
        .orderBy(desc(cargaDistribucion.creadoEn))
        .limit(1);

      let cargaFormateada = null;

      if (cargaRow) {
        const [vehRow] = await db
          .select({
            id: vehiculo.id,
            placa: vehiculo.placa,
            marca: vehiculo.marca,
            modelo: vehiculo.modelo,
            tipo_vehiculo: vehiculo.tipoVehiculo,
          })
          .from(vehiculo)
          .where(eq(vehiculo.id, cargaRow.vehiculoId))
          .limit(1);

        const ubicacionIds = Array.from(
          new Set([cargaRow.bodegaMovilId, cargaRow.almacenOrigenId]),
        );
        const ubicacionesRows = await db
          .select({
            id: ubicacion.id,
            codigo: ubicacion.codigo,
            nombre: ubicacion.nombre,
          })
          .from(ubicacion)
          .where(inArray(ubicacion.id, ubicacionIds));
        const ubicacionMap = new Map(ubicacionesRows.map((u) => [u.id, u]));

        const detallesRows = await db
          .select({
            detalle: cargaDetalle,
            producto: {
              id: producto.id,
              codigoInterno: producto.codigoInterno,
              nombre: producto.nombre,
              unidadBase: producto.unidadBase,
            },
            presentacion: {
              id: presentacion.id,
              nombre: presentacion.nombre,
              factor: presentacion.factor,
            },
          })
          .from(cargaDetalle)
          .innerJoin(producto, eq(cargaDetalle.productoId, producto.id))
          .leftJoin(
            presentacion,
            eq(cargaDetalle.presentacionId, presentacion.id),
          )
          .where(eq(cargaDetalle.cargaDistribucionId, cargaRow.id));

        const prodIdsCarga = detallesRows.map((d) => d.detalle.productoId);
        const saldosRows =
          prodIdsCarga.length > 0
            ? await db
                .select()
                .from(stockSaldo)
                .where(
                  and(
                    eq(stockSaldo.ubicacionId, cargaRow.bodegaMovilId),
                    inArray(stockSaldo.productoId, prodIdsCarga),
                  ),
                )
            : [];
        const saldosMap = new Map(
          saldosRows.map((s) => [s.productoId, Number(s.cantidadFisica)]),
        );

        cargaFormateada = {
          id: cargaRow.id,
          codigo: cargaRow.codigo,
          estado: cargaRow.estado,
          fecha_salida: cargaRow.fechaSalida,
          vehiculo: vehRow ?? null,
          bodega_movil: ubicacionMap.get(cargaRow.bodegaMovilId) ?? null,
          almacen_origen: ubicacionMap.get(cargaRow.almacenOrigenId) ?? null,
          observaciones: cargaRow.observaciones,
          items: detallesRows.map((d) => ({
            producto_id: d.detalle.productoId,
            producto_codigo: d.producto.codigoInterno,
            producto_nombre: d.producto.nombre,
            unidad_base: d.producto.unidadBase,
            presentacion_id: d.detalle.presentacionId,
            presentacion_nombre: d.presentacion?.id ? d.presentacion.nombre : null,
            presentacion_factor: d.presentacion?.id
              ? Number(d.presentacion.factor)
              : 1,
            cantidad_cargada_total_base: Number(d.detalle.cantidadTotalBase),
            cantidad_presentacion: Number(d.detalle.cantidadPresentacion),
            cantidad_sueltas: Number(d.detalle.cantidadUnidadesSueltas),
            stock_actual_bodega_movil: saldosMap.get(d.detalle.productoId) ?? 0,
          })),
        };
      }

      return {
        timestamp_servidor: timestampServidor.toISOString(),
        es_incremental: esIncremental,
        ultima_sincronizacion_recibida: desdeStr ?? null,
        totales: {
          categorias: categoriasFormateadas.length,
          productos: productosFormateados.length,
          presentaciones: presentacionesFormateadas.length,
          listas_precios: listasPreciosFormateadas.length,
          clientes: clientesFormateados.length,
          tiene_carga_activa: Boolean(cargaFormateada),
        },
        datos: {
          categorias: categoriasFormateadas,
          productos: productosFormateados,
          presentaciones: presentacionesFormateadas,
          listas_precios: listasPreciosFormateadas,
          clientes: clientesFormateados,
          carga_activa: cargaFormateada,
        },
      };
    });

    return c.json(payload);
  },
);
