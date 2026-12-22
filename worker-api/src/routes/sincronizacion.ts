import { Hono } from 'hono';
import { z } from 'zod';
import { and, asc, desc, eq, gt, gte, ilike, inArray, lte, or, sql } from 'drizzle-orm';
import { withDb, type DbTransaction } from '../db/client';
import {
  cargaDetalle,
  cargaDistribucion,
  categoria,
  cliente,
  dispositivoMovil,
  listaPrecio,
  movimientoKardex,
  operacionSincronizada,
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

const TIPO_OPERACION_SYNC = [
  'VENTA',
  'COBRO',
  'DEVOLUCION',
  'SOBRANTE',
  'PEDIDO',
  'CLIENTE_NUEVO',
] as const;

const METODO_PAGO_PUSH = [
  'EFECTIVO',
  'YAPE',
  'PLIN',
  'TRANSFERENCIA',
  'CREDITO',
  'PENDIENTE',
] as const;

const TIPO_DOCUMENTO_MOVIL = ['DNI', 'RUC', 'CE', 'OTRO'] as const;
type TipoDocumentoMovil = (typeof TIPO_DOCUMENTO_MOVIL)[number];

export function validarDocumentoClienteMovil(
  tipo: TipoDocumentoMovil,
  numero: string,
): string | null {
  const limpio = numero.trim();
  if (tipo === 'DNI' && !/^\d{8}$/.test(limpio)) {
    return 'El DNI debe tener exactamente 8 dígitos numéricos.';
  }
  if (tipo === 'RUC' && !/^\d{11}$/.test(limpio)) {
    return 'El RUC debe tener exactamente 11 dígitos numéricos.';
  }
  if (tipo === 'CE' && !/^[A-Za-z0-9]{6,12}$/.test(limpio)) {
    return 'El Carnet de Extranjería (CE) debe tener entre 6 y 12 caracteres alfanuméricos.';
  }
  if (tipo === 'OTRO' && (limpio.length < 3 || limpio.length > 20)) {
    return 'El documento debe tener entre 3 y 20 caracteres.';
  }
  return null;
}

export const clienteNuevoDatosSchema = z
  .object({
    cliente_local_id: uuidCustomSchema.optional(),
    tipo_documento: z.enum(TIPO_DOCUMENTO_MOVIL).optional(),
    numero_documento: z.string().trim().min(3, 'Número de documento obligatorio.').max(20),
    razon_social: z
      .string()
      .trim()
      .min(2, 'La razón social o nombre debe tener al menos 2 caracteres.')
      .max(200),
    direccion: z.string().trim().max(250).optional().nullable(),
    telefono: z.string().trim().max(30).optional().nullable(),
    email: z
      .union([z.string().trim().email('Correo electrónico inválido.').max(100), z.literal('')])
      .optional()
      .nullable(),
    lista_precio_id: uuidCustomSchema.optional().nullable(),
  })
  .superRefine((data, ctx) => {
    const tipo =
      data.tipo_documento ?? (data.numero_documento.length === 11 ? 'RUC' : 'DNI');
    const err = validarDocumentoClienteMovil(tipo, data.numero_documento);
    if (err) {
      ctx.addIssue({ code: 'custom', path: ['numero_documento'], message: err });
    }
  });

export const detalleOperacionPushSchema = z
  .object({
    producto_id: uuidCustomSchema,
    presentacion_id: uuidCustomSchema.optional().nullable(),
    cantidad: z.coerce.number().positive('La cantidad debe ser mayor a 0.').optional(),
    cantidad_base: z.coerce.number().positive('La cantidad base debe ser mayor a 0.').optional(),
    precio_unitario: z.coerce.number().min(0, 'El precio unitario no puede ser negativo.').optional().default(0),
    subtotal: z.coerce.number().min(0).optional(),
    producto_nombre: z.string().trim().max(200).optional(),
  })
  .superRefine((data, ctx) => {
    const cant = data.cantidad_base ?? data.cantidad;
    if (cant === undefined || !Number.isFinite(cant) || cant <= 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['cantidad'],
        message: 'Debe especificar cantidad o cantidad_base mayor a 0.',
      });
    }
  });

export const operacionPushItemSchema = z.object({
  id: uuidCustomSchema,
  tipo_operacion: z.enum(TIPO_OPERACION_SYNC),
  carga_distribucion_id: uuidCustomSchema.optional().nullable(),
  cliente_id: uuidCustomSchema.optional().nullable(),
  fecha_operacion: isoDateStringSchema,
  total: z.coerce.number().min(0).optional().default(0),
  monto_cobrado: z.coerce.number().min(0).optional(),
  metodo_pago: z.enum(METODO_PAGO_PUSH).optional(),
  datos: z.record(z.string(), z.unknown()).optional(),
  detalles: z.array(detalleOperacionPushSchema).optional(),
  items: z.array(detalleOperacionPushSchema).optional(),
  observaciones: z.string().trim().max(500).optional().nullable(),
  metadatos: z.record(z.string(), z.unknown()).optional(),
});

export const sincronizacionPushSchema = z.object({
  dispositivo_id: uuidCustomSchema.optional(),
  codigo_dispositivo: z.string().trim().max(50).optional(),
  operaciones: z
    .array(operacionPushItemSchema)
    .max(100, 'El lote no puede exceder 100 operaciones por solicitud.'),
});

export const consultarOperacionesObservadasQuerySchema = z.object({
  estado_sync: z
    .enum(['OBSERVADA', 'RESUELTA_APROBADA', 'RESUELTA_RECHAZADA', 'APLICADA', 'TODAS'])
    .optional(),
  dispositivo_id: uuidCustomSchema.optional(),
  usuario_id: uuidCustomSchema.optional(),
  carga_distribucion_id: uuidCustomSchema.optional(),
  tipo_operacion: z.enum(TIPO_OPERACION_SYNC).optional(),
  fecha_desde: isoDateStringSchema.optional(),
  fecha_hasta: isoDateStringSchema.optional(),
  limite: z.coerce.number().int().min(1).max(500).optional().default(100),
  formato: z.enum(['json', 'csv']).optional(),
});

export const resolverOperacionObservadaSchema = z.object({
  accion: z.enum(['APROBAR', 'RECHAZAR']),
  nota_resolucion: z
    .string()
    .trim()
    .min(5, 'La justificación administrativa debe tener al menos 5 caracteres.')
    .max(500, 'La justificación no puede exceder 500 caracteres.'),
  almacen_regularizacion_id: uuidCustomSchema.optional(),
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

// =============================================================================
// HELPERS DE COSTO PROMEDIO, NORMALIZACIÓN Y CSV (BLOQUE 2)
// =============================================================================

type MetodoPagoCanonico = 'EFECTIVO' | 'YAPE' | 'PLIN' | 'TRANSFERENCIA' | 'CREDITO';

function normalizarMetodoPago(raw: unknown): MetodoPagoCanonico {
  if (typeof raw !== 'string') return 'EFECTIVO';
  const upper = raw.trim().toUpperCase();
  if (upper === 'PENDIENTE' || upper === 'CREDITO') return 'CREDITO';
  if (upper === 'YAPE' || upper === 'PLIN' || upper === 'TRANSFERENCIA') {
    return upper;
  }
  return 'EFECTIVO';
}

/**
 * Calcula el costo promedio ponderado vigente de un producto en una ubicación
 * (siempre costo de inventario, NUNCA precio de venta).
 */
async function obtenerCostoPromedioVigente(
  tx: DbTransaction,
  productoId: string,
  ubicacionId: string,
  fallbackUbicacionId?: string | null,
): Promise<number> {
  const queryCosto = async (ubId: string): Promise<number> => {
    const res = await tx.execute<{ costo_promedio: string | null }>(sql`
      SELECT
        CASE
          WHEN COALESCE(SUM(cantidad_base), 0) > 0
          THEN ROUND(COALESCE(SUM(cantidad_base * COALESCE(costo_unitario, 0)), 0) / SUM(cantidad_base), 4)
          ELSE 0
        END AS costo_promedio
      FROM movimiento_kardex
      WHERE producto_id = ${productoId}::uuid
        AND ubicacion_id = ${ubId}::uuid
        AND cantidad_base > 0
        AND costo_unitario IS NOT NULL
    `);
    const parsed = res.rows[0]?.costo_promedio ? Number(res.rows[0].costo_promedio) : 0;
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
  };

  const costoBodega = await queryCosto(ubicacionId);
  if (costoBodega > 0) return costoBodega;

  if (fallbackUbicacionId && fallbackUbicacionId !== ubicacionId) {
    return queryCosto(fallbackUbicacionId);
  }

  return 0;
}

type StockSaldoLockRow = {
  producto_id: string;
  cantidad_fisica: string | number;
  cantidad_reservada: string | number;
};

async function bloquearStockSaldo(
  tx: DbTransaction,
  ubicacionId: string,
  productoIds: string[],
): Promise<Map<string, { cantidadFisica: number; cantidadReservada: number }>> {
  const unicosOrdenados = Array.from(new Set(productoIds)).sort();
  const mapa = new Map<string, { cantidadFisica: number; cantidadReservada: number }>();

  for (const prodId of unicosOrdenados) {
    const res = await tx.execute<StockSaldoLockRow>(sql`
      SELECT producto_id, cantidad_fisica, cantidad_reservada
      FROM stock_saldo
      WHERE ubicacion_id = ${ubicacionId}::uuid
        AND producto_id = ${prodId}::uuid
      FOR UPDATE
    `);

    const row = res.rows[0];
    mapa.set(prodId, {
      cantidadFisica: row ? Number(row.cantidad_fisica) : 0,
      cantidadReservada: row ? Number(row.cantidad_reservada) : 0,
    });
  }

  return mapa;
}

function escaparCeldaCsv(valor: unknown): string {
  if (valor === null || valor === undefined) return '""';
  let str = String(valor);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

function convertirOperacionesObservadasACsv(
  filas: Array<{
    id: string;
    tipo_operacion: string;
    estado_sync: string;
    motivo_observacion: string | null;
    fecha_operacion: Date | string;
    fecha_registro: Date | string;
    latencia_sincronizacion_segundos: number;
    vendedor?: { nombre_completo?: string; username?: string } | null;
    dispositivo?: { codigo_dispositivo?: string } | null;
    carga?: { codigo?: string } | null;
    resolutor?: { nombre_completo?: string; username?: string } | null;
    fecha_resolucion?: Date | string | null;
    nota_resolucion?: string | null;
  }>,
): string {
  const encabezados = [
    'ID Operación',
    'Tipo Operación',
    'Estado',
    'Motivo Observación',
    'Vendedor',
    'Dispositivo',
    'Carga',
    'Fecha Móvil (Operación)',
    'Fecha Central (Registro)',
    'Latencia (seg)',
    'Resolutor',
    'Fecha Resolución',
    'Nota Resolución',
  ];

  const lineas = [encabezados.map(escaparCeldaCsv).join(',')];

  for (const fila of filas) {
    const valores = [
      fila.id,
      fila.tipo_operacion,
      fila.estado_sync,
      fila.motivo_observacion ?? '',
      fila.vendedor?.nombre_completo ?? fila.vendedor?.username ?? '',
      fila.dispositivo?.codigo_dispositivo ?? '',
      fila.carga?.codigo ?? '',
      fila.fecha_operacion instanceof Date
        ? fila.fecha_operacion.toISOString()
        : fila.fecha_operacion,
      fila.fecha_registro instanceof Date
        ? fila.fecha_registro.toISOString()
        : fila.fecha_registro,
      fila.latencia_sincronizacion_segundos,
      fila.resolutor?.nombre_completo ?? fila.resolutor?.username ?? '',
      fila.fecha_resolucion instanceof Date
        ? fila.fecha_resolucion.toISOString()
        : fila.fecha_resolucion ?? '',
      fila.nota_resolucion ?? '',
    ];
    lineas.push(valores.map(escaparCeldaCsv).join(','));
  }

  return lineas.join('\r\n');
}

// =============================================================================
// 3. SINCRONIZACIÓN ASCENDENTE POR LOTES (POST /api/sync/push)
// =============================================================================

interface ResultadoOperacionPush {
  id: string;
  tipo_operacion: string;
  estado_sync: 'APLICADA' | 'OBSERVADA' | 'RESUELTA_APROBADA' | 'RESUELTA_RECHAZADA';
  motivo_observacion?: string | null;
  ya_procesado: boolean;
  mensaje?: string;
  cliente_id?: string;
  cliente_local_id?: string;
}

sincronizacionRoutes.post(
  '/push',
  requireRoles(
    ROLES.ADMINISTRADOR_PROPIETARIO,
    ROLES.ADMINISTRADOR_SECUNDARIO,
    ROLES.OPERADOR_ALMACEN,
    ROLES.VENDEDOR,
  ),
  async (c) => {
    const user = c.get('user')!;
    const ipOrigen = c.get('clientIp');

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

    // 2. Validación de cabecera X-Device-Id
    const rawDeviceId = c.req.header('x-device-id');
    if (!rawDeviceId || !rawDeviceId.trim()) {
      throw new AppError(400, 'Cabecera X-Device-Id requerida.', 'MISSING_DEVICE_ID');
    }
    const deviceId = parseUuidParam(rawDeviceId, 'X-Device-Id');

    // 3. Validación del cuerpo (máximo 100 operaciones, UUIDs con uuidCustomSchema)
    const dto = await parseJsonBody(c, sincronizacionPushSchema);
    const timestampServidor = new Date();

    if (dto.operaciones.length === 0) {
      return c.json({
        total_recibidas: 0,
        total_aplicadas: 0,
        total_observadas: 0,
        total_reintentos_ignorados: 0,
        timestamp_servidor: timestampServidor.toISOString(),
        resultados: [],
      });
    }

    const respuesta = await withDb(c.env, async (db) => {
      const [dispositivo] = await db
        .select()
        .from(dispositivoMovil)
        .where(eq(dispositivoMovil.id, deviceId))
        .limit(1);

      let totalAplicadas = 0;
      let totalObservadas = 0;
      let totalReintentosIgnorados = 0;
      const resultados: ResultadoOperacionPush[] = [];

      for (const op of dto.operaciones) {
        try {
          const resOp = await db.transaction(async (tx): Promise<ResultadoOperacionPush> => {
            // A) IDEMPOTENCIA ESTRICTA POR UUID (antes de validar estado de carga)
            const [existente] = await tx
              .select()
              .from(operacionSincronizada)
              .where(eq(operacionSincronizada.id, op.id))
              .limit(1);

            if (existente) {
              const datosPrev = (existente.datosOperacion as Record<string, unknown> | null) ?? {};
              return {
                id: op.id,
                tipo_operacion: existente.tipoOperacion,
                estado_sync: existente.estadoSync as ResultadoOperacionPush['estado_sync'],
                motivo_observacion: existente.motivoObservacion,
                ya_procesado: true,
                cliente_id:
                  typeof datosPrev.cliente_id_servidor === 'string'
                    ? datosPrev.cliente_id_servidor
                    : typeof datosPrev.cliente_id === 'string'
                      ? datosPrev.cliente_id
                      : undefined,
                cliente_local_id:
                  typeof datosPrev.cliente_local_id === 'string'
                    ? datosPrev.cliente_local_id
                    : undefined,
                mensaje:
                  'Operación previamente sincronizada. Reintento procesado de forma idempotente sin duplicidad.',
              };
            }

            // B) Verificar terminal activo, autorizado y perteneciente al usuario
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

            const fechaOperacionMovil = new Date(op.fecha_operacion);

            // C) Resolver carga de distribución asociada
            let cargaAsociada: typeof cargaDistribucion.$inferSelect | null = null;
            if (op.carga_distribucion_id) {
              const [cargaRow] = await tx
                .select()
                .from(cargaDistribucion)
                .where(eq(cargaDistribucion.id, op.carga_distribucion_id))
                .limit(1);

              if (cargaRow && cargaRow.trabajadorId !== user.id) {
                throw new AppError(
                  403,
                  'No está autorizado para registrar operaciones sobre una carga asignada a otro trabajador.',
                  'FORBIDDEN_CARGA_ACCESS',
                );
              }

              if (cargaRow && cargaRow.estado === 'EN_RUTA') {
                cargaAsociada = cargaRow;
              }
            } else if (
              op.tipo_operacion === 'VENTA' ||
              op.tipo_operacion === 'DEVOLUCION' ||
              op.tipo_operacion === 'SOBRANTE'
            ) {
              const [cargaActiva] = await tx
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

              cargaAsociada = cargaActiva ?? null;
            }

            // -----------------------------------------------------------------
            // CASO 1: CLIENTE_NUEVO
            // -----------------------------------------------------------------
            if (op.tipo_operacion === 'CLIENTE_NUEVO') {
              const rawDatos = (op.datos ?? {}) as Record<string, unknown>;
              const parsedCli = clienteNuevoDatosSchema.safeParse({
                ...rawDatos,
                cliente_local_id:
                  rawDatos.cliente_local_id ?? op.cliente_id ?? undefined,
              });

              if (!parsedCli.success) {
                const motivo = parsedCli.error.issues
                  .map((i) => `${i.path.join('.') || 'datos'}: ${i.message}`)
                  .join('; ');

                await tx.insert(operacionSincronizada).values({
                  id: op.id,
                  dispositivoId: dispositivo.id,
                  usuarioId: user.id,
                  cargaDistribucionId: cargaAsociada?.id ?? op.carga_distribucion_id ?? null,
                  tipoOperacion: 'CLIENTE_NUEVO',
                  estadoSync: 'OBSERVADA',
                  datosOperacion: rawDatos,
                  motivoObservacion: `Datos de cliente inválidos: ${motivo}`,
                  fechaOperacion: fechaOperacionMovil,
                  fechaRegistro: timestampServidor,
                  ipOrigen,
                });

                return {
                  id: op.id,
                  tipo_operacion: 'CLIENTE_NUEVO',
                  estado_sync: 'OBSERVADA',
                  motivo_observacion: `Datos de cliente inválidos: ${motivo}`,
                  ya_procesado: false,
                  mensaje: 'Cliente nuevo observado por error de validación de documento o datos.',
                };
              }

              const datosCli = parsedCli.data;
              const tipoDoc: TipoDocumentoMovil =
                datosCli.tipo_documento ??
                (datosCli.numero_documento.length === 11 ? 'RUC' : 'DNI');

              const [clienteExistente] = await tx
                .select()
                .from(cliente)
                .where(
                  and(
                    eq(cliente.tipoDocumento, tipoDoc),
                    eq(cliente.numeroDocumento, datosCli.numero_documento),
                  ),
                )
                .limit(1);

              let clienteFinal = clienteExistente ?? null;

              if (!clienteFinal) {
                let listaIdValida: string | null = null;
                if (datosCli.lista_precio_id) {
                  const [lp] = await tx
                    .select({ id: listaPrecio.id })
                    .from(listaPrecio)
                    .where(
                      and(
                        eq(listaPrecio.id, datosCli.lista_precio_id),
                        eq(listaPrecio.activo, true),
                      ),
                    )
                    .limit(1);
                  listaIdValida = lp?.id ?? null;
                }

                if (!listaIdValida) {
                  const [lpDefault] = await tx
                    .select({ id: listaPrecio.id })
                    .from(listaPrecio)
                    .where(eq(listaPrecio.activo, true))
                    .orderBy(asc(listaPrecio.creadoEn))
                    .limit(1);

                  if (!lpDefault) {
                    throw new AppError(
                      400,
                      'No existe una lista de precios activa configurada para registrar clientes.',
                      'NO_ACTIVE_PRICE_LIST',
                    );
                  }
                  listaIdValida = lpDefault.id;
                }

                const [nuevoCli] = await tx
                  .insert(cliente)
                  .values({
                    tipoDocumento: tipoDoc,
                    numeroDocumento: datosCli.numero_documento,
                    razonSocial: datosCli.razon_social,
                    direccion: datosCli.direccion || 'En ruta',
                    telefono: datosCli.telefono || null,
                    email: datosCli.email || null,
                    listaPrecioId: listaIdValida,
                    activo: true,
                  })
                  .returning();

                clienteFinal = nuevoCli;

                await registrarAuditoria(tx, {
                  entidad: 'cliente',
                  registroId: nuevoCli.id,
                  accion: 'INSERT',
                  usuarioId: user.id,
                  dispositivoId: dispositivo.id,
                  ipOrigen,
                  valorNuevo: {
                    documento: `${tipoDoc} ${nuevoCli.numeroDocumento}`,
                    razon_social: nuevoCli.razonSocial,
                    origen: 'SYNC_MOVIL',
                  },
                });
              }

              await tx.insert(operacionSincronizada).values({
                id: op.id,
                dispositivoId: dispositivo.id,
                usuarioId: user.id,
                cargaDistribucionId: cargaAsociada?.id ?? op.carga_distribucion_id ?? null,
                tipoOperacion: 'CLIENTE_NUEVO',
                estadoSync: 'APLICADA',
                datosOperacion: {
                  ...datosCli,
                  tipo_documento: tipoDoc,
                  cliente_local_id: datosCli.cliente_local_id ?? op.cliente_id ?? null,
                  cliente_id: clienteFinal.id,
                  cliente_id_servidor: clienteFinal.id,
                },
                motivoObservacion: null,
                fechaOperacion: fechaOperacionMovil,
                fechaRegistro: timestampServidor,
                ipOrigen,
              });

              return {
                id: op.id,
                tipo_operacion: 'CLIENTE_NUEVO',
                estado_sync: 'APLICADA',
                ya_procesado: false,
                cliente_id: clienteFinal.id,
                cliente_local_id: datosCli.cliente_local_id ?? op.cliente_id ?? undefined,
                mensaje: 'Cliente registrado o conciliado exitosamente.',
              };
            }

            // -----------------------------------------------------------------
            // CASO 2: VENTA (Contrato exacto con Liquidaciones de Yordi)
            // -----------------------------------------------------------------
            if (op.tipo_operacion === 'VENTA') {
              const rawItems = op.items ?? op.detalles ?? [];
              const metodoPago = normalizarMetodoPago(
                op.metodo_pago ?? op.metadatos?.metodo_pago,
              );
              const montoCobradoInput =
                op.monto_cobrado ??
                (typeof op.metadatos?.monto_cobrado === 'number'
                  ? op.metadatos.monto_cobrado
                  : undefined);

              let motivoObservacion: string | null = null;
              let clienteIdResuelto = op.cliente_id ?? null;
              let clienteRow: typeof cliente.$inferSelect | null = null;

              if (rawItems.length === 0) {
                motivoObservacion = 'La venta en ruta no contiene ítems.';
              }

              // Resolver cliente (incluyendo remapeo desde CLIENTE_NUEVO previo)
              if (!motivoObservacion) {
                if (!clienteIdResuelto) {
                  motivoObservacion = 'La venta en ruta no especifica cliente_id.';
                } else {
                  const [foundCli] = await tx
                    .select()
                    .from(cliente)
                    .where(eq(cliente.id, clienteIdResuelto))
                    .limit(1);

                  if (foundCli) {
                    clienteRow = foundCli;
                  } else {
                    const remapRes = await tx.execute<{
                      cliente_id_servidor: string | null;
                    }>(sql`
                      SELECT COALESCE(
                        datos_operacion->>'cliente_id_servidor',
                        datos_operacion->>'cliente_id'
                      ) AS cliente_id_servidor
                      FROM operacion_sincronizada
                      WHERE tipo_operacion = 'CLIENTE_NUEVO'
                        AND estado_sync = 'APLICADA'
                        AND datos_operacion->>'cliente_local_id' = ${clienteIdResuelto}
                      ORDER BY fecha_registro DESC
                      LIMIT 1
                    `);

                    const mappedId = remapRes.rows[0]?.cliente_id_servidor ?? null;
                    if (mappedId) {
                      const [mappedCli] = await tx
                        .select()
                        .from(cliente)
                        .where(eq(cliente.id, mappedId))
                        .limit(1);
                      if (mappedCli) {
                        clienteRow = mappedCli;
                        clienteIdResuelto = mappedCli.id;
                      }
                    }

                    if (!clienteRow) {
                      motivoObservacion = `Cliente ID '${clienteIdResuelto}' no encontrado en el servidor. Sincronice primero el cliente nuevo.`;
                    }
                  }
                }
              }

              // Validar carga EN_RUTA activa del vendedor
              if (!motivoObservacion && !cargaAsociada) {
                motivoObservacion =
                  'No existe una carga de distribución en estado EN_RUTA activa para este vendedor.';
              }

              // Validar precios contra precio_producto de la lista_precio del cliente
              const itemsNormalizados: Array<{
                producto_id: string;
                presentacion_id: string | null;
                cantidad_base: number;
                cantidad: number;
                precio_unitario: number;
                subtotal: number;
                producto_nombre?: string;
              }> = [];

              if (!motivoObservacion && clienteRow) {
                const prodIds = Array.from(new Set(rawItems.map((it) => it.producto_id)));
                const preciosRows = await tx
                  .select()
                  .from(precioProducto)
                  .where(
                    and(
                      eq(precioProducto.listaPrecioId, clienteRow.listaPrecioId),
                      inArray(precioProducto.productoId, prodIds),
                    ),
                  );
                const preciosMap = new Map(
                  preciosRows.map((p) => [p.productoId, Number(p.precio)]),
                );

                for (const item of rawItems) {
                  const cantBase = Number((item.cantidad_base ?? item.cantidad ?? 0).toFixed(3));
                  const precioOficial = preciosMap.get(item.producto_id);

                  if (precioOficial === undefined || !Number.isFinite(precioOficial)) {
                    motivoObservacion = `Producto '${item.producto_id}' sin precio asignado en la lista de precios del cliente.`;
                    break;
                  }

                  const precioEnviado = Number(item.precio_unitario ?? 0);
                  if (Math.abs(precioEnviado - precioOficial) > 0.01) {
                    motivoObservacion = `Precio unitario enviado (${precioEnviado.toFixed(2)}) no coincide con el precio autorizado (${precioOficial.toFixed(2)}) para el producto ${item.producto_id}.`;
                    break;
                  }

                  const subtotalAutorizado = Number((cantBase * precioOficial).toFixed(2));
                  itemsNormalizados.push({
                    producto_id: item.producto_id,
                    presentacion_id: item.presentacion_id ?? null,
                    cantidad_base: cantBase,
                    cantidad: cantBase,
                    precio_unitario: precioOficial,
                    subtotal: subtotalAutorizado,
                    ...(item.producto_nombre ? { producto_nombre: item.producto_nombre } : {}),
                  });
                }
              }

              // Si falló antes de validar precios, normalizar items tal como llegaron para trazabilidad
              if (itemsNormalizados.length === 0 && rawItems.length > 0) {
                for (const item of rawItems) {
                  const cantBase = Number((item.cantidad_base ?? item.cantidad ?? 0).toFixed(3));
                  const precio = Number(item.precio_unitario ?? 0);
                  itemsNormalizados.push({
                    producto_id: item.producto_id,
                    presentacion_id: item.presentacion_id ?? null,
                    cantidad_base: cantBase,
                    cantidad: cantBase,
                    precio_unitario: precio,
                    subtotal: Number((item.subtotal ?? cantBase * precio).toFixed(2)),
                    ...(item.producto_nombre ? { producto_nombre: item.producto_nombre } : {}),
                  });
                }
              }

              const totalCalculado = Number(
                itemsNormalizados.reduce((acc, it) => acc + it.subtotal, 0).toFixed(2),
              );
              const montoCobradoFinal =
                metodoPago === 'CREDITO'
                  ? Number((montoCobradoInput ?? 0).toFixed(2))
                  : Number((montoCobradoInput ?? totalCalculado).toFixed(2));

              // Estructura EXACTA esperada por Liquidaciones (Dev 3) + compatibilidad UI Observadas
              const datosOperacionVenta = {
                cliente_id: clienteIdResuelto,
                metodo_pago: metodoPago,
                total: totalCalculado,
                monto_cobrado: montoCobradoFinal,
                observaciones: op.observaciones ?? null,
                items: itemsNormalizados.map((it) => ({
                  producto_id: it.producto_id,
                  presentacion_id: it.presentacion_id,
                  cantidad_base: it.cantidad_base,
                  precio_unitario: it.precio_unitario,
                  subtotal: it.subtotal,
                })),
                detalles: itemsNormalizados,
                metadatos: {
                  ...(op.metadatos ?? {}),
                  metodo_pago: metodoPago,
                  monto_cobrado: montoCobradoFinal,
                },
              };

              // Bloquear stock_saldo de bodega_movil con SELECT ... FOR UPDATE
              if (!motivoObservacion && cargaAsociada) {
                const requeridosPorProducto = new Map<string, number>();
                for (const it of itemsNormalizados) {
                  const prev = requeridosPorProducto.get(it.producto_id) ?? 0;
                  requeridosPorProducto.set(
                    it.producto_id,
                    Number((prev + it.cantidad_base).toFixed(3)),
                  );
                }

                const saldosBloqueados = await bloquearStockSaldo(
                  tx,
                  cargaAsociada.bodegaMovilId,
                  Array.from(requeridosPorProducto.keys()),
                );

                for (const [prodId, cantRequerida] of requeridosPorProducto.entries()) {
                  const disponible = saldosBloqueados.get(prodId)?.cantidadFisica ?? 0;
                  if (disponible + 0.0001 < cantRequerida) {
                    motivoObservacion = `Stock insuficiente en bodega móvil para el producto ${prodId}: disponible ${disponible}, requerido ${cantRequerida}.`;
                    break;
                  }
                }
              }

              // Caso OBSERVADA: nunca lanzar HTTP 500 por falta de stock/precio/cliente
              if (motivoObservacion) {
                await tx.insert(operacionSincronizada).values({
                  id: op.id,
                  dispositivoId: dispositivo.id,
                  usuarioId: user.id,
                  cargaDistribucionId: cargaAsociada?.id ?? op.carga_distribucion_id ?? null,
                  tipoOperacion: 'VENTA',
                  estadoSync: 'OBSERVADA',
                  datosOperacion: datosOperacionVenta,
                  motivoObservacion,
                  fechaOperacion: fechaOperacionMovil,
                  fechaRegistro: timestampServidor,
                  ipOrigen,
                });

                await registrarAuditoria(tx, {
                  entidad: 'operacion_sincronizada',
                  registroId: op.id,
                  accion: 'INSERT',
                  usuarioId: user.id,
                  dispositivoId: dispositivo.id,
                  ipOrigen,
                  valorNuevo: {
                    tipo_operacion: 'VENTA',
                    estado_sync: 'OBSERVADA',
                    motivo: motivoObservacion,
                    carga_distribucion_id: cargaAsociada?.id ?? op.carga_distribucion_id ?? null,
                  },
                });

                return {
                  id: op.id,
                  tipo_operacion: 'VENTA',
                  estado_sync: 'OBSERVADA',
                  motivo_observacion: motivoObservacion,
                  ya_procesado: false,
                  mensaje: 'Operación registrada en estado OBSERVADA para revisión administrativa.',
                };
              }

              // Caso APLICADA: persistir operación + descontar bodega_movil + Kárdex con costo promedio
              await tx.insert(operacionSincronizada).values({
                id: op.id,
                dispositivoId: dispositivo.id,
                usuarioId: user.id,
                cargaDistribucionId: cargaAsociada!.id,
                tipoOperacion: 'VENTA',
                estadoSync: 'APLICADA',
                datosOperacion: datosOperacionVenta,
                motivoObservacion: null,
                fechaOperacion: fechaOperacionMovil,
                fechaRegistro: timestampServidor,
                ipOrigen,
              });

              for (const item of itemsNormalizados) {
                const costoPromedio = await obtenerCostoPromedioVigente(
                  tx,
                  item.producto_id,
                  cargaAsociada!.bodegaMovilId,
                  cargaAsociada!.almacenOrigenId,
                );

                await tx.insert(movimientoKardex).values({
                  id: crypto.randomUUID(),
                  productoId: item.producto_id,
                  ubicacionId: cargaAsociada!.bodegaMovilId,
                  tipo: 'VENTA_RUTA',
                  cantidadBase: (-item.cantidad_base).toFixed(3),
                  costoUnitario: costoPromedio.toFixed(4),
                  documentoTipo: 'VENTA_MOVIL',
                  documentoId: op.id,
                  motivo: `Venta móvil sincronizada - Carga ${cargaAsociada!.codigo}`,
                  usuarioId: user.id,
                  dispositivoId: dispositivo.id,
                  fechaOperacion: fechaOperacionMovil,
                  fechaRegistro: timestampServidor,
                });

                await tx.execute(sql`
                  UPDATE stock_saldo
                  SET cantidad_fisica = cantidad_fisica - ${item.cantidad_base}::numeric,
                      actualizado_en = NOW()
                  WHERE producto_id = ${item.producto_id}::uuid
                    AND ubicacion_id = ${cargaAsociada!.bodegaMovilId}::uuid
                `);
              }

              return {
                id: op.id,
                tipo_operacion: 'VENTA',
                estado_sync: 'APLICADA',
                ya_procesado: false,
                mensaje: 'Venta aplicada correctamente al Kárdex y stock de la bodega móvil.',
              };
            }

            // -----------------------------------------------------------------
            // CASO 3: DEVOLUCION y SOBRANTE (reingreso/ajuste en bodega_movil)
            // -----------------------------------------------------------------
            if (op.tipo_operacion === 'DEVOLUCION' || op.tipo_operacion === 'SOBRANTE') {
              const rawItems = op.items ?? op.detalles ?? [];
              const tipoKardex =
                op.tipo_operacion === 'DEVOLUCION' ? 'DEVOLUCION_RUTA' : 'SOBRANTE_RUTA';

              if (!cargaAsociada) {
                const motivo = `No existe una carga EN_RUTA activa para aplicar ${op.tipo_operacion}.`;
                await tx.insert(operacionSincronizada).values({
                  id: op.id,
                  dispositivoId: dispositivo.id,
                  usuarioId: user.id,
                  cargaDistribucionId: op.carga_distribucion_id ?? null,
                  tipoOperacion: op.tipo_operacion,
                  estadoSync: 'OBSERVADA',
                  datosOperacion: op as unknown as Record<string, unknown>,
                  motivoObservacion: motivo,
                  fechaOperacion: fechaOperacionMovil,
                  fechaRegistro: timestampServidor,
                  ipOrigen,
                });

                return {
                  id: op.id,
                  tipo_operacion: op.tipo_operacion,
                  estado_sync: 'OBSERVADA',
                  motivo_observacion: motivo,
                  ya_procesado: false,
                  mensaje: motivo,
                };
              }

              const prodIds = rawItems.map((it) => it.producto_id);
              await bloquearStockSaldo(tx, cargaAsociada.bodegaMovilId, prodIds);

              for (const item of rawItems) {
                const cantBase = Number((item.cantidad_base ?? item.cantidad ?? 0).toFixed(3));
                const costoPromedio = await obtenerCostoPromedioVigente(
                  tx,
                  item.producto_id,
                  cargaAsociada.bodegaMovilId,
                  cargaAsociada.almacenOrigenId,
                );

                await tx.execute(sql`
                  INSERT INTO stock_saldo (producto_id, ubicacion_id, cantidad_fisica, cantidad_reservada, actualizado_en)
                  VALUES (${item.producto_id}::uuid, ${cargaAsociada.bodegaMovilId}::uuid, ${cantBase}::numeric, 0, NOW())
                  ON CONFLICT (producto_id, ubicacion_id)
                  DO UPDATE SET
                    cantidad_fisica = stock_saldo.cantidad_fisica + ${cantBase}::numeric,
                    actualizado_en = NOW()
                `);

                await tx.insert(movimientoKardex).values({
                  id: crypto.randomUUID(),
                  productoId: item.producto_id,
                  ubicacionId: cargaAsociada.bodegaMovilId,
                  tipo: tipoKardex,
                  cantidadBase: cantBase.toFixed(3),
                  costoUnitario: costoPromedio.toFixed(4),
                  documentoTipo: tipoKardex,
                  documentoId: op.id,
                  motivo:
                    op.tipo_operacion === 'DEVOLUCION'
                      ? `Devolución en ruta aplicada a carga ${cargaAsociada.codigo}`
                      : `Sobrante reportado en ruta: ${op.observaciones || 'Ajuste operativo'}`,
                  usuarioId: user.id,
                  dispositivoId: dispositivo.id,
                  fechaOperacion: fechaOperacionMovil,
                  fechaRegistro: timestampServidor,
                });
              }

              await tx.insert(operacionSincronizada).values({
                id: op.id,
                dispositivoId: dispositivo.id,
                usuarioId: user.id,
                cargaDistribucionId: cargaAsociada.id,
                tipoOperacion: op.tipo_operacion,
                estadoSync: 'APLICADA',
                datosOperacion: op as unknown as Record<string, unknown>,
                motivoObservacion: null,
                fechaOperacion: fechaOperacionMovil,
                fechaRegistro: timestampServidor,
                ipOrigen,
              });

              return {
                id: op.id,
                tipo_operacion: op.tipo_operacion,
                estado_sync: 'APLICADA',
                ya_procesado: false,
                mensaje:
                  op.tipo_operacion === 'DEVOLUCION'
                    ? 'Devolución aplicada al stock y Kárdex de la bodega móvil.'
                    : 'Sobrante registrado con ajuste en el Kárdex de la bodega móvil.',
              };
            }

            // -----------------------------------------------------------------
            // CASO 4: COBRO / PEDIDO
            // -----------------------------------------------------------------
            await tx.insert(operacionSincronizada).values({
              id: op.id,
              dispositivoId: dispositivo.id,
              usuarioId: user.id,
              cargaDistribucionId: cargaAsociada?.id ?? op.carga_distribucion_id ?? null,
              tipoOperacion: op.tipo_operacion,
              estadoSync: 'APLICADA',
              datosOperacion: op as unknown as Record<string, unknown>,
              motivoObservacion: null,
              fechaOperacion: fechaOperacionMovil,
              fechaRegistro: timestampServidor,
              ipOrigen,
            });

            if (op.tipo_operacion === 'COBRO') {
              await registrarAuditoria(tx, {
                entidad: 'cobro_movil',
                registroId: op.id,
                accion: 'INSERT',
                usuarioId: user.id,
                dispositivoId: dispositivo.id,
                ipOrigen,
                valorNuevo: {
                  carga_distribucion_id: cargaAsociada?.id ?? op.carga_distribucion_id ?? null,
                  monto: op.monto_cobrado ?? op.total,
                  metodo_pago: normalizarMetodoPago(op.metodo_pago ?? op.metadatos?.metodo_pago),
                },
              });
            }

            return {
              id: op.id,
              tipo_operacion: op.tipo_operacion,
              estado_sync: 'APLICADA',
              ya_procesado: false,
              mensaje: `Operación ${op.tipo_operacion} procesada exitosamente.`,
            };
          });

          if (resOp.ya_procesado) {
            totalReintentosIgnorados++;
          } else if (resOp.estado_sync === 'OBSERVADA') {
            totalObservadas++;
          } else {
            totalAplicadas++;
          }
          resultados.push(resOp);
        } catch (err) {
          // Errores de autorización (403) se propagan para bloquear acceso indebido
          if (err instanceof AppError && err.statusCode === 403) {
            throw err;
          }

          const motivoError =
            err instanceof AppError
              ? err.message
              : 'Error procesando la operación en el servidor.';

          totalObservadas++;
          resultados.push({
            id: op.id,
            tipo_operacion: op.tipo_operacion,
            estado_sync: 'OBSERVADA',
            motivo_observacion: motivoError,
            ya_procesado: false,
            mensaje: 'Operación no pudo aplicarse y quedó pendiente de revisión.',
          });
        }
      }

      if (dispositivo) {
        await db
          .update(dispositivoMovil)
          .set({ ultimaSincronizacion: timestampServidor })
          .where(eq(dispositivoMovil.id, dispositivo.id));
      }

      return {
        total_recibidas: dto.operaciones.length,
        total_aplicadas: totalAplicadas,
        total_observadas: totalObservadas,
        total_reintentos_ignorados: totalReintentosIgnorados,
        timestamp_servidor: timestampServidor.toISOString(),
        resultados,
      };
    });

    return c.json(respuesta);
  },
);

// =============================================================================
// 4. AUDITORÍA Y RESOLUCIÓN DE OPERACIONES OBSERVADAS (HITO 13)
// =============================================================================

async function enriquecerOperacionesObservadas(
  db: Parameters<Parameters<typeof withDb>[1]>[0],
  ops: Array<typeof operacionSincronizada.$inferSelect>,
) {
  if (ops.length === 0) return [];

  const dispositivoIds = Array.from(new Set(ops.map((o) => o.dispositivoId)));
  const usuarioIds = Array.from(
    new Set(
      ops.flatMap((o) =>
        [o.usuarioId, o.usuarioResolutorId].filter((id): id is string => Boolean(id)),
      ),
    ),
  );
  const cargaIds = Array.from(
    new Set(ops.map((o) => o.cargaDistribucionId).filter((id): id is string => Boolean(id))),
  );

  const [dispositivosRows, usuariosRows, cargasRows] = await Promise.all([
    dispositivoIds.length > 0
      ? db
          .select({
            id: dispositivoMovil.id,
            codigo_dispositivo: dispositivoMovil.codigoDispositivo,
            modelo: dispositivoMovil.modelo,
            version_app: dispositivoMovil.versionApp,
          })
          .from(dispositivoMovil)
          .where(inArray(dispositivoMovil.id, dispositivoIds))
      : Promise.resolve([]),
    usuarioIds.length > 0
      ? db
          .select({
            id: usuario.id,
            nombre_completo: usuario.nombreCompleto,
            username: usuario.username,
            rol: usuario.rol,
          })
          .from(usuario)
          .where(inArray(usuario.id, usuarioIds))
      : Promise.resolve([]),
    cargaIds.length > 0
      ? db
          .select({
            id: cargaDistribucion.id,
            codigo: cargaDistribucion.codigo,
            estado: cargaDistribucion.estado,
            vehiculoId: cargaDistribucion.vehiculoId,
            bodegaMovilId: cargaDistribucion.bodegaMovilId,
            almacenOrigenId: cargaDistribucion.almacenOrigenId,
          })
          .from(cargaDistribucion)
          .where(inArray(cargaDistribucion.id, cargaIds))
      : Promise.resolve([]),
  ]);

  const vehiculoIds = Array.from(new Set(cargasRows.map((c) => c.vehiculoId)));
  const ubicacionIds = Array.from(
    new Set(cargasRows.flatMap((c) => [c.bodegaMovilId, c.almacenOrigenId])),
  );

  const [vehiculosRows, ubicacionesRows] = await Promise.all([
    vehiculoIds.length > 0
      ? db
          .select({ id: vehiculo.id, placa: vehiculo.placa })
          .from(vehiculo)
          .where(inArray(vehiculo.id, vehiculoIds))
      : Promise.resolve([]),
    ubicacionIds.length > 0
      ? db
          .select({ id: ubicacion.id, codigo: ubicacion.codigo, nombre: ubicacion.nombre })
          .from(ubicacion)
          .where(inArray(ubicacion.id, ubicacionIds))
      : Promise.resolve([]),
  ]);

  const devMap = new Map(dispositivosRows.map((d) => [d.id, d]));
  const usrMap = new Map(usuariosRows.map((u) => [u.id, u]));
  const vehMap = new Map(vehiculosRows.map((v) => [v.id, v]));
  const ubMap = new Map(ubicacionesRows.map((u) => [u.id, u]));
  const cargaMap = new Map(cargasRows.map((c) => [c.id, c]));

  return ops.map((op) => {
    const latenciaSegundos = Math.max(
      0,
      Math.round((op.fechaRegistro.getTime() - op.fechaOperacion.getTime()) / 1000),
    );
    const cargaRow = op.cargaDistribucionId ? cargaMap.get(op.cargaDistribucionId) : undefined;

    return {
      id: op.id,
      tipo_operacion: op.tipoOperacion,
      estado_sync: op.estadoSync,
      motivo_observacion: op.motivoObservacion,
      fecha_operacion: op.fechaOperacion,
      fecha_registro: op.fechaRegistro,
      latencia_sincronizacion_segundos: latenciaSegundos,
      latencia_minutos: Number((latenciaSegundos / 60).toFixed(1)),
      ip_origen: op.ipOrigen ?? '-',
      dispositivo: devMap.get(op.dispositivoId) ?? null,
      vendedor: usrMap.get(op.usuarioId) ?? null,
      resolutor: op.usuarioResolutorId ? usrMap.get(op.usuarioResolutorId) ?? null : null,
      fecha_resolucion: op.fechaResolucion,
      nota_resolucion: op.notaResolucion,
      movimiento_ajuste_id: op.movimientoAjusteId,
      carga: cargaRow
        ? {
            id: cargaRow.id,
            codigo: cargaRow.codigo,
            estado: cargaRow.estado,
            vehiculo_placa: vehMap.get(cargaRow.vehiculoId)?.placa ?? '-',
            bodega_movil: ubMap.get(cargaRow.bodegaMovilId) ?? null,
            almacen_origen: ubMap.get(cargaRow.almacenOrigenId) ?? null,
          }
        : null,
      datos: op.datosOperacion,
    };
  });
}

// GET /api/sync/operaciones-observadas
sincronizacionRoutes.get(
  '/operaciones-observadas',
  requireRoles(
    ROLES.ADMINISTRADOR_PROPIETARIO,
    ROLES.ADMINISTRADOR_SECUNDARIO,
    ROLES.OPERADOR_ALMACEN,
  ),
  async (c) => {
    const query = parseQueryParams(c, consultarOperacionesObservadasQuerySchema);
    const estadoFiltro =
      query.estado_sync === 'TODAS' ? undefined : query.estado_sync ?? 'OBSERVADA';

    const data = await withDb(c.env, async (db) => {
      const baseConditions = [];
      if (query.dispositivo_id) {
        baseConditions.push(eq(operacionSincronizada.dispositivoId, query.dispositivo_id));
      }
      if (query.usuario_id) {
        baseConditions.push(eq(operacionSincronizada.usuarioId, query.usuario_id));
      }
      if (query.carga_distribucion_id) {
        baseConditions.push(
          eq(operacionSincronizada.cargaDistribucionId, query.carga_distribucion_id),
        );
      }
      if (query.tipo_operacion) {
        baseConditions.push(eq(operacionSincronizada.tipoOperacion, query.tipo_operacion));
      }
      if (query.fecha_desde) {
        baseConditions.push(
          gte(operacionSincronizada.fechaOperacion, new Date(query.fecha_desde)),
        );
      }
      if (query.fecha_hasta) {
        baseConditions.push(
          lte(operacionSincronizada.fechaOperacion, new Date(query.fecha_hasta)),
        );
      }

      const listConditions = [...baseConditions];
      if (estadoFiltro) {
        listConditions.push(eq(operacionSincronizada.estadoSync, estadoFiltro));
      }

      const kpiWhere = baseConditions.length > 0 ? and(...baseConditions) : undefined;
      const listWhere = listConditions.length > 0 ? and(...listConditions) : undefined;

      // KPIs globales por estado (independientes de la pestaña estado_sync activa)
      const [kpiRows, ops] = await Promise.all([
        db
          .select({
            estadoSync: operacionSincronizada.estadoSync,
            total: sql<number>`count(*)::int`,
            latenciaPromSeg: sql<number>`COALESCE(AVG(GREATEST(0, EXTRACT(EPOCH FROM (fecha_registro - fecha_operacion)))), 0)::float`,
          })
          .from(operacionSincronizada)
          .where(kpiWhere)
          .groupBy(operacionSincronizada.estadoSync),
        db
          .select()
          .from(operacionSincronizada)
          .where(listWhere)
          .orderBy(desc(operacionSincronizada.fechaRegistro))
          .limit(query.limite),
      ]);

      let totalObservadas = 0;
      let totalAprobadas = 0;
      let totalRechazadas = 0;
      let totalPonderado = 0;
      let sumaLatenciaSeg = 0;

      for (const row of kpiRows) {
        if (row.estadoSync === 'OBSERVADA') totalObservadas = row.total;
        else if (row.estadoSync === 'RESUELTA_APROBADA') totalAprobadas = row.total;
        else if (row.estadoSync === 'RESUELTA_RECHAZADA') totalRechazadas = row.total;

        if (
          row.estadoSync === 'OBSERVADA' ||
          row.estadoSync === 'RESUELTA_APROBADA' ||
          row.estadoSync === 'RESUELTA_RECHAZADA'
        ) {
          totalPonderado += row.total;
          sumaLatenciaSeg += row.latenciaPromSeg * row.total;
        }
      }

      const latenciaPromedioMinutos =
        totalPonderado > 0
          ? Number((sumaLatenciaSeg / totalPonderado / 60).toFixed(1))
          : 0;

      const items = await enriquecerOperacionesObservadas(db, ops);

      return {
        total: items.length,
        resumen: {
          total_consultadas: items.length,
          estado_filtrado: estadoFiltro ?? 'TODAS',
          total_observadas: totalObservadas,
          total_aprobadas: totalAprobadas,
          total_rechazadas: totalRechazadas,
          latencia_promedio_minutos: latenciaPromedioMinutos,
          fecha_consulta: new Date().toISOString(),
        },
        items,
      };
    });

    if (query.formato === 'csv') {
      const csv = convertirOperacionesObservadasACsv(data.items);
      c.header('Content-Type', 'text/csv; charset=utf-8');
      c.header('Content-Disposition', 'attachment; filename="operaciones_observadas.csv"');
      return c.body(csv);
    }

    return c.json(data);
  },
);

// GET /api/sync/operaciones-observadas/:id
sincronizacionRoutes.get(
  '/operaciones-observadas/:id',
  requireRoles(
    ROLES.ADMINISTRADOR_PROPIETARIO,
    ROLES.ADMINISTRADOR_SECUNDARIO,
    ROLES.OPERADOR_ALMACEN,
  ),
  async (c) => {
    const id = parseUuidParam(c.req.param('id'));

    const item = await withDb(c.env, async (db) => {
      const [op] = await db
        .select()
        .from(operacionSincronizada)
        .where(eq(operacionSincronizada.id, id))
        .limit(1);

      if (!op) return null;
      const [enriquecida] = await enriquecerOperacionesObservadas(db, [op]);
      return enriquecida ?? null;
    });

    if (!item) {
      throw new AppError(
        404,
        `No se encontró la operación sincronizada con ID '${id}'.`,
        'OPERATION_NOT_FOUND',
      );
    }

    return c.json(item);
  },
);

// PATCH /api/sync/operaciones-observadas/:id/resolver
sincronizacionRoutes.patch(
  '/operaciones-observadas/:id/resolver',
  requireRoles(ROLES.ADMINISTRADOR_PROPIETARIO, ROLES.ADMINISTRADOR_SECUNDARIO),
  async (c) => {
    const id = parseUuidParam(c.req.param('id'));
    const dto = await parseJsonBody(c, resolverOperacionObservadaSchema);
    const user = c.get('user')!;
    const ipOrigen = c.get('clientIp');
    const timestampResolucion = new Date();

    const resultado = await withDb(c.env, async (db) => {
      return db.transaction(async (tx) => {
        // Bloqueo pesimista sobre la operación para evitar doble resolución concurrente
        const lockOp = await tx.execute<{ id: string }>(sql`
          SELECT id FROM operacion_sincronizada
          WHERE id = ${id}::uuid
          FOR UPDATE
        `);

        if (lockOp.rows.length === 0) {
          throw new AppError(
            404,
            `No se encontró la operación observada con ID '${id}'.`,
            'OPERATION_NOT_FOUND',
          );
        }

        const [op] = await tx
          .select()
          .from(operacionSincronizada)
          .where(eq(operacionSincronizada.id, id))
          .limit(1);

        if (!op) {
          throw new AppError(
            404,
            `No se encontró la operación observada con ID '${id}'.`,
            'OPERATION_NOT_FOUND',
          );
        }

        if (op.estadoSync !== 'OBSERVADA') {
          throw new AppError(
            400,
            `La operación ya ha sido procesada previamente con estado: ${op.estadoSync}. No admite re-resolución.`,
            'OPERATION_ALREADY_RESOLVED',
          );
        }

        // CASO 1: RECHAZO ADMINISTRATIVO
        if (dto.accion === 'RECHAZAR') {
          const [rechazada] = await tx
            .update(operacionSincronizada)
            .set({
              estadoSync: 'RESUELTA_RECHAZADA',
              usuarioResolutorId: user.id,
              fechaResolucion: timestampResolucion,
              notaResolucion: dto.nota_resolucion,
              actualizadoEn: timestampResolucion,
            })
            .where(eq(operacionSincronizada.id, id))
            .returning();

          await registrarAuditoria(tx, {
            entidad: 'operacion_sincronizada',
            registroId: id,
            accion: 'RESOLUCION',
            usuarioId: user.id,
            ipOrigen,
            valorAnterior: { estado_sync: op.estadoSync },
            valorNuevo: {
              estado_sync: 'RESUELTA_RECHAZADA',
              nota_resolucion: dto.nota_resolucion,
              usuario_resolutor_id: user.id,
            },
          });

          const [enriquecida] = await enriquecerOperacionesObservadas(
            tx as unknown as Parameters<Parameters<typeof withDb>[1]>[0],
            [rechazada],
          );

          return {
            mensaje: 'Operación observada rechazada formalmente sin alteración de inventario.',
            operacion: enriquecida,
          };
        }

        // CASO 2: APROBACIÓN ADMINISTRATIVA CON REGULARIZACIÓN DE KÁRDEX
        let bodegaMovilId: string | null = null;
        let almacenOrigenId: string | null = null;

        if (op.cargaDistribucionId) {
          const [carga] = await tx
            .select({
              bodegaMovilId: cargaDistribucion.bodegaMovilId,
              almacenOrigenId: cargaDistribucion.almacenOrigenId,
            })
            .from(cargaDistribucion)
            .where(eq(cargaDistribucion.id, op.cargaDistribucionId))
            .limit(1);
          if (carga) {
            bodegaMovilId = carga.bodegaMovilId;
            almacenOrigenId = carga.almacenOrigenId;
          }
        }

        if (!bodegaMovilId) {
          if (dto.almacen_regularizacion_id) {
            bodegaMovilId = dto.almacen_regularizacion_id;
          } else {
            // Nunca consultar ubicacion.tipo = 'TIENDA_PRINCIPAL' (no existe en CHECK constraint)
            const [defaultUbicacion] = await tx
              .select({ id: ubicacion.id })
              .from(ubicacion)
              .where(
                and(
                  eq(ubicacion.activo, true),
                  inArray(ubicacion.tipo, ['BODEGA_MOVIL', 'ALMACEN']),
                ),
              )
              .limit(1);

            if (!defaultUbicacion) {
              throw new AppError(
                400,
                'No se encontró una bodega o almacén válido para registrar la regularización.',
                'NO_VALID_LOCATION',
              );
            }
            bodegaMovilId = defaultUbicacion.id;
          }
        }

        const datosOp = (op.datosOperacion as Record<string, unknown> | null) ?? {};
        const detallesRaw = Array.isArray(datosOp.items)
          ? (datosOp.items as Array<Record<string, unknown>>)
          : Array.isArray(datosOp.detalles)
            ? (datosOp.detalles as Array<Record<string, unknown>>)
            : [];

        let ultimoMovimientoAjusteId: string | null = null;

        if (op.tipoOperacion === 'VENTA' && detallesRaw.length > 0) {
          const prodIds = detallesRaw
            .map((d) => (typeof d.producto_id === 'string' ? d.producto_id : ''))
            .filter(Boolean);

          const saldosBodega = await bloquearStockSaldo(tx, bodegaMovilId, prodIds);
          const saldosOrigen =
            dto.almacen_regularizacion_id && dto.almacen_regularizacion_id !== bodegaMovilId
              ? await bloquearStockSaldo(tx, dto.almacen_regularizacion_id, prodIds)
              : null;

          for (const item of detallesRaw) {
            const productoId = typeof item.producto_id === 'string' ? item.producto_id : null;
            const cantidadRequerida = Number(item.cantidad_base ?? item.cantidad ?? 0);
            if (!productoId || !Number.isFinite(cantidadRequerida) || cantidadRequerida <= 0) {
              continue;
            }

            const costoPromedio = await obtenerCostoPromedioVigente(
              tx,
              productoId,
              bodegaMovilId,
              dto.almacen_regularizacion_id ?? almacenOrigenId,
            );

            const stockDisponible = saldosBodega.get(productoId)?.cantidadFisica ?? 0;
            const deficit = Number((cantidadRequerida - stockDisponible).toFixed(3));

            if (deficit > 0) {
              const idAjuste = crypto.randomUUID();
              ultimoMovimientoAjusteId = idAjuste;

              if (
                dto.almacen_regularizacion_id &&
                dto.almacen_regularizacion_id !== bodegaMovilId &&
                saldosOrigen
              ) {
                const origenInfo = saldosOrigen.get(productoId) ?? {
                  cantidadFisica: 0,
                  cantidadReservada: 0,
                };
                const stockOrigenDisponible = Number(
                  (origenInfo.cantidadFisica - origenInfo.cantidadReservada).toFixed(3),
                );

                if (stockOrigenDisponible + 0.0001 < deficit) {
                  throw new AppError(
                    400,
                    `El almacén de regularización no dispone de stock suficiente para compensar el faltante. Requerido: ${deficit}, Disponible: ${stockOrigenDisponible}.`,
                    'INSUFFICIENT_REGULARIZATION_STOCK',
                  );
                }

                await tx.insert(movimientoKardex).values({
                  id: crypto.randomUUID(),
                  productoId,
                  ubicacionId: dto.almacen_regularizacion_id,
                  tipo: 'AJUSTE',
                  cantidadBase: (-deficit).toFixed(3),
                  costoUnitario: costoPromedio.toFixed(4),
                  documentoTipo: 'VENTA_MOVIL',
                  documentoId: op.id,
                  motivo: `Salida compensatoria para venta observada ${op.id} - ${dto.nota_resolucion}`,
                  usuarioId: user.id,
                  fechaOperacion: timestampResolucion,
                  fechaRegistro: timestampResolucion,
                });

                await tx.execute(sql`
                  UPDATE stock_saldo
                  SET cantidad_fisica = cantidad_fisica - ${deficit}::numeric,
                      actualizado_en = NOW()
                  WHERE producto_id = ${productoId}::uuid
                    AND ubicacion_id = ${dto.almacen_regularizacion_id}::uuid
                `);

                origenInfo.cantidadFisica = Number((origenInfo.cantidadFisica - deficit).toFixed(3));

                await tx.insert(movimientoKardex).values({
                  id: idAjuste,
                  productoId,
                  ubicacionId: bodegaMovilId,
                  tipo: 'AJUSTE',
                  cantidadBase: deficit.toFixed(3),
                  costoUnitario: costoPromedio.toFixed(4),
                  documentoTipo: 'VENTA_MOVIL',
                  documentoId: op.id,
                  motivo: `Ingreso compensatorio regularizado - ${dto.nota_resolucion}`,
                  usuarioId: user.id,
                  fechaOperacion: timestampResolucion,
                  fechaRegistro: timestampResolucion,
                });

                await tx.execute(sql`
                  INSERT INTO stock_saldo (producto_id, ubicacion_id, cantidad_fisica, cantidad_reservada, actualizado_en)
                  VALUES (${productoId}::uuid, ${bodegaMovilId}::uuid, ${deficit}::numeric, 0, NOW())
                  ON CONFLICT (producto_id, ubicacion_id)
                  DO UPDATE SET
                    cantidad_fisica = stock_saldo.cantidad_fisica + ${deficit}::numeric,
                    actualizado_en = NOW()
                `);
              } else {
                await tx.insert(movimientoKardex).values({
                  id: idAjuste,
                  productoId,
                  ubicacionId: bodegaMovilId,
                  tipo: 'AJUSTE',
                  cantidadBase: deficit.toFixed(3),
                  costoUnitario: costoPromedio.toFixed(4),
                  documentoTipo: 'VENTA_MOVIL',
                  documentoId: op.id,
                  motivo: `Ajuste compensatorio directo por venta observada - ${dto.nota_resolucion}`,
                  usuarioId: user.id,
                  fechaOperacion: timestampResolucion,
                  fechaRegistro: timestampResolucion,
                });

                await tx.execute(sql`
                  INSERT INTO stock_saldo (producto_id, ubicacion_id, cantidad_fisica, cantidad_reservada, actualizado_en)
                  VALUES (${productoId}::uuid, ${bodegaMovilId}::uuid, ${deficit}::numeric, 0, NOW())
                  ON CONFLICT (producto_id, ubicacion_id)
                  DO UPDATE SET
                    cantidad_fisica = stock_saldo.cantidad_fisica + ${deficit}::numeric,
                    actualizado_en = NOW()
                `);
              }
            }

            await tx.insert(movimientoKardex).values({
              id: crypto.randomUUID(),
              productoId,
              ubicacionId: bodegaMovilId,
              tipo: 'VENTA_RUTA',
              cantidadBase: (-cantidadRequerida).toFixed(3),
              costoUnitario: costoPromedio.toFixed(4),
              documentoTipo: 'VENTA_MOVIL',
              documentoId: op.id,
              motivo: `Venta regularizada tras resolución de observación - ${dto.nota_resolucion}`,
              usuarioId: user.id,
              fechaOperacion: op.fechaOperacion,
              fechaRegistro: timestampResolucion,
            });

            await tx.execute(sql`
              UPDATE stock_saldo
              SET cantidad_fisica = cantidad_fisica - ${cantidadRequerida}::numeric,
                  actualizado_en = NOW()
              WHERE producto_id = ${productoId}::uuid
                AND ubicacion_id = ${bodegaMovilId}::uuid
            `);

            const bodegaInfo = saldosBodega.get(productoId);
            if (bodegaInfo) {
              bodegaInfo.cantidadFisica = Number(
                (bodegaInfo.cantidadFisica + Math.max(0, deficit) - cantidadRequerida).toFixed(3),
              );
            }
          }
        }

        const [aprobada] = await tx
          .update(operacionSincronizada)
          .set({
            estadoSync: 'RESUELTA_APROBADA',
            usuarioResolutorId: user.id,
            fechaResolucion: timestampResolucion,
            notaResolucion: dto.nota_resolucion,
            movimientoAjusteId: ultimoMovimientoAjusteId,
            actualizadoEn: timestampResolucion,
          })
          .where(eq(operacionSincronizada.id, id))
          .returning();

        await registrarAuditoria(tx, {
          entidad: 'operacion_sincronizada',
          registroId: id,
          accion: 'RESOLUCION',
          usuarioId: user.id,
          ipOrigen,
          valorAnterior: { estado_sync: op.estadoSync },
          valorNuevo: {
            estado_sync: 'RESUELTA_APROBADA',
            nota_resolucion: dto.nota_resolucion,
            movimiento_ajuste_id: ultimoMovimientoAjusteId,
            usuario_resolutor_id: user.id,
          },
        });

        const [enriquecida] = await enriquecerOperacionesObservadas(
          tx as unknown as Parameters<Parameters<typeof withDb>[1]>[0],
          [aprobada],
        );

        return {
          mensaje: 'Operación observada aprobada exitosamente y regularizada en Kárdex.',
          operacion: enriquecida,
        };
      });
    });

    return c.json(resultado);
  },
);
