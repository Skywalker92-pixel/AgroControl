import { Hono } from 'hono';
import { z } from 'zod';
import { and, asc, eq, ilike, inArray, ne, or, sql } from 'drizzle-orm';
import { withDb, type DbClient, type DbTransaction } from '../db/client';
import { cargaDistribucion, ubicacion, usuario, vehiculo } from '../db/schema';
import { authMiddleware, requireRoles } from '../middleware/auth';
import { AppError } from '../middleware/error-handler';
import {
  parseJsonBody,
  parseQueryParams,
  parseUuidParam,
  uuidCustomSchema,
} from '../middleware/validate';
import { registrarAuditoria } from '../lib/auditoria';
import { invalidateAlmacenesCache } from '../lib/kv-cache';
import { ROLES, type AppContext } from '../types/env';

const PLACA_REGEX = /^[A-Z0-9-]{5,15}$/;

export function normalizarPlaca(placa: string): string {
  return placa.trim().toUpperCase();
}

export const crearVehiculoSchema = z.object({
  placa: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase())
    .refine((v) => PLACA_REGEX.test(v), {
      message: 'La placa debe tener entre 5 y 15 caracteres alfanuméricos o guiones (ej. ABC-123).',
    }),
  marca: z.string().trim().max(50).optional().nullable(),
  modelo: z.string().trim().max(50).optional().nullable(),
  tipo_vehiculo: z.string().trim().max(50).optional().default('CAMIONETA'),
  capacidad_kg: z.coerce.number().min(0).optional().nullable(),
  capacidad_volumen: z.coerce.number().min(0).optional().nullable(),
  conductor_habitual_id: uuidCustomSchema.optional().nullable(),
  observaciones: z.string().trim().max(500).optional().nullable(),
});

export const actualizarVehiculoSchema = z.object({
  placa: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase())
    .refine((v) => PLACA_REGEX.test(v), {
      message: 'La placa debe tener entre 5 y 15 caracteres alfanuméricos o guiones.',
    })
    .optional(),
  marca: z.string().trim().max(50).optional().nullable(),
  modelo: z.string().trim().max(50).optional().nullable(),
  tipo_vehiculo: z.string().trim().max(50).optional(),
  capacidad_kg: z.coerce.number().min(0).optional().nullable(),
  capacidad_volumen: z.coerce.number().min(0).optional().nullable(),
  conductor_habitual_id: uuidCustomSchema.optional().nullable(),
  observaciones: z.string().trim().max(500).optional().nullable(),
  activo: z.boolean().optional(),
});

const consultarVehiculosQuerySchema = z.object({
  busqueda: z.string().trim().optional(),
  soloActivos: z.enum(['true', 'false']).optional(),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
});

async function obtenerVehiculoDetallado(executor: DbClient | DbTransaction, id: string) {
  const [vRow] = await executor
    .select({
      vehiculo,
      conductor: {
        id: usuario.id,
        nombre_completo: usuario.nombreCompleto,
        username: usuario.username,
        rol: usuario.rol,
        email: usuario.email,
      },
    })
    .from(vehiculo)
    .leftJoin(usuario, eq(vehiculo.conductorHabitualId, usuario.id))
    .where(eq(vehiculo.id, id))
    .limit(1);

  if (!vRow) {
    throw new AppError(404, `El vehículo con ID '${id}' no existe.`, 'VEHICLE_NOT_FOUND');
  }

  const [bodega] = await executor
    .select({
      id: ubicacion.id,
      codigo: ubicacion.codigo,
      nombre: ubicacion.nombre,
      activo: ubicacion.activo,
    })
    .from(ubicacion)
    .where(and(eq(ubicacion.vehiculoId, id), eq(ubicacion.tipo, 'BODEGA_MOVIL')))
    .limit(1);

  const [cargaActiva] = await executor
    .select({
      id: cargaDistribucion.id,
      codigo: cargaDistribucion.codigo,
      fecha_salida: cargaDistribucion.fechaSalida,
      trabajador_id: cargaDistribucion.trabajadorId,
    })
    .from(cargaDistribucion)
    .where(and(eq(cargaDistribucion.vehiculoId, id), eq(cargaDistribucion.estado, 'EN_RUTA')))
    .limit(1);

  return {
    id: vRow.vehiculo.id,
    placa: vRow.vehiculo.placa,
    marca: vRow.vehiculo.marca,
    modelo: vRow.vehiculo.modelo,
    tipo_vehiculo: vRow.vehiculo.tipoVehiculo,
    capacidad_kg: vRow.vehiculo.capacidadKg !== null ? Number(vRow.vehiculo.capacidadKg) : null,
    capacidad_volumen:
      vRow.vehiculo.capacidadVolumen !== null ? Number(vRow.vehiculo.capacidadVolumen) : null,
    conductor_habitual_id: vRow.vehiculo.conductorHabitualId,
    activo: vRow.vehiculo.activo,
    observaciones: vRow.vehiculo.observaciones,
    creado_en: vRow.vehiculo.creadoEn,
    actualizado_en: vRow.vehiculo.actualizadoEn,
    conductor_habitual: vRow.conductor?.id ? vRow.conductor : null,
    bodega_movil: bodega ?? null,
    carga_activa: cargaActiva ?? null,
  };
}

export const vehiculosRoutes = new Hono<AppContext>();

vehiculosRoutes.use('*', authMiddleware);

vehiculosRoutes.use('*', async (c, next) => {
  await next();
  if (c.req.method !== 'GET' && c.req.method !== 'HEAD' && c.res.status < 400) {
    await invalidateAlmacenesCache(c.env);
  }
});

// POST /api/distribucion/vehiculos
vehiculosRoutes.post(
  '/',
  requireRoles(
    ROLES.ADMINISTRADOR_PROPIETARIO,
    ROLES.ADMINISTRADOR_SECUNDARIO,
    ROLES.OPERADOR_ALMACEN,
  ),
  async (c) => {
    const dto = await parseJsonBody(c, crearVehiculoSchema);
    const user = c.get('user')!;
    const ipOrigen = c.get('clientIp');

    const created = await withDb(c.env, async (db) => {
      return db.transaction(async (tx) => {
        const [duplicado] = await tx
          .select({ id: vehiculo.id })
          .from(vehiculo)
          .where(eq(vehiculo.placa, dto.placa))
          .limit(1);

        if (duplicado) {
          throw new AppError(
            409,
            `Ya existe un vehículo registrado con la placa '${dto.placa}'.`,
            'DUPLICATE_PLATE',
          );
        }

        if (dto.conductor_habitual_id) {
          const [conductor] = await tx
            .select({ id: usuario.id })
            .from(usuario)
            .where(eq(usuario.id, dto.conductor_habitual_id))
            .limit(1);

          if (!conductor) {
            throw new AppError(
              404,
              `El usuario conductor con ID '${dto.conductor_habitual_id}' no existe.`,
              'DRIVER_NOT_FOUND',
            );
          }
        }

        const [nuevo] = await tx
          .insert(vehiculo)
          .values({
            placa: dto.placa,
            marca: dto.marca || null,
            modelo: dto.modelo || null,
            tipoVehiculo: dto.tipo_vehiculo || 'CAMIONETA',
            capacidadKg: dto.capacidad_kg != null ? dto.capacidad_kg.toFixed(2) : null,
            capacidadVolumen:
              dto.capacidad_volumen != null ? dto.capacidad_volumen.toFixed(2) : null,
            conductorHabitualId: dto.conductor_habitual_id || null,
            observaciones: dto.observaciones || null,
            activo: true,
          })
          .returning();

        // Aprovisionar atómicamente la BODEGA_MOVIL lógica del vehículo
        const codigoBodega = `BM-${dto.placa}`;
        const nombreBodega = `Bodega Móvil - ${dto.placa}${dto.marca ? ` (${dto.marca})` : ''}`;

        const [bodegaExistente] = await tx
          .select({ id: ubicacion.id })
          .from(ubicacion)
          .where(eq(ubicacion.codigo, codigoBodega))
          .limit(1);

        let bodegaMovilId: string;
        if (bodegaExistente) {
          await tx
            .update(ubicacion)
            .set({
              vehiculoId: nuevo.id,
              trabajadorId: dto.conductor_habitual_id || null,
              activo: true,
            })
            .where(eq(ubicacion.id, bodegaExistente.id));
          bodegaMovilId = bodegaExistente.id;
        } else {
          const [bodegaNueva] = await tx
            .insert(ubicacion)
            .values({
              tipo: 'BODEGA_MOVIL',
              codigo: codigoBodega,
              nombre: nombreBodega,
              vehiculoId: nuevo.id,
              trabajadorId: dto.conductor_habitual_id || null,
              activo: true,
            })
            .returning({ id: ubicacion.id });
          bodegaMovilId = bodegaNueva.id;
        }

        await registrarAuditoria(tx, {
          entidad: 'vehiculo',
          registroId: nuevo.id,
          accion: 'INSERT',
          usuarioId: user.id,
          ipOrigen,
          valorNuevo: {
            placa: nuevo.placa,
            tipo_vehiculo: nuevo.tipoVehiculo,
            bodega_movil_id: bodegaMovilId,
          },
        });

        return obtenerVehiculoDetallado(tx, nuevo.id);
      });
    });

    return c.json(created, 201);
  },
);

// GET /api/distribucion/vehiculos
vehiculosRoutes.get('/', async (c) => {
  const query = parseQueryParams(c, consultarVehiculosQuerySchema);

  const result = await withDb(c.env, async (db) => {
    const conditions = [];
    if (query.soloActivos === 'true') conditions.push(eq(vehiculo.activo, true));
    if (query.soloActivos === 'false') conditions.push(eq(vehiculo.activo, false));
    if (query.busqueda) {
      const pattern = `%${query.busqueda}%`;
      conditions.push(
        or(
          ilike(vehiculo.placa, pattern),
          ilike(vehiculo.marca, pattern),
          ilike(vehiculo.modelo, pattern),
          ilike(vehiculo.tipoVehiculo, pattern),
        ),
      );
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [{ total }] = await db
      .select({ total: sql<number>`count(*)::int` })
      .from(vehiculo)
      .where(whereClause);

    const baseQ = db
      .select({
        vehiculo,
        conductor: {
          id: usuario.id,
          nombre_completo: usuario.nombreCompleto,
          username: usuario.username,
          rol: usuario.rol,
          email: usuario.email,
        },
      })
      .from(vehiculo)
      .leftJoin(usuario, eq(vehiculo.conductorHabitualId, usuario.id))
      .where(whereClause)
      .orderBy(asc(vehiculo.placa));

    const rows =
      query.limit !== undefined
        ? await baseQ.limit(query.limit).offset(((query.page ?? 1) - 1) * query.limit)
        : await baseQ;

    const ids = rows.map((r) => r.vehiculo.id);
    const bodegas =
      ids.length > 0
        ? await db
            .select({
              id: ubicacion.id,
              codigo: ubicacion.codigo,
              nombre: ubicacion.nombre,
              activo: ubicacion.activo,
              vehiculoId: ubicacion.vehiculoId,
            })
            .from(ubicacion)
            .where(and(inArray(ubicacion.vehiculoId, ids), eq(ubicacion.tipo, 'BODEGA_MOVIL')))
        : [];

    const cargasActivas =
      ids.length > 0
        ? await db
            .select({
              id: cargaDistribucion.id,
              codigo: cargaDistribucion.codigo,
              fecha_salida: cargaDistribucion.fechaSalida,
              vehiculoId: cargaDistribucion.vehiculoId,
            })
            .from(cargaDistribucion)
            .where(
              and(
                inArray(cargaDistribucion.vehiculoId, ids),
                eq(cargaDistribucion.estado, 'EN_RUTA'),
              ),
            )
        : [];

    const bodegaMap = new Map(bodegas.map((b) => [b.vehiculoId, b]));
    const cargaMap = new Map(cargasActivas.map((ca) => [ca.vehiculoId, ca]));

    const items = rows.map((r) => {
      const bm = bodegaMap.get(r.vehiculo.id);
      const ca = cargaMap.get(r.vehiculo.id);
      return {
        id: r.vehiculo.id,
        placa: r.vehiculo.placa,
        marca: r.vehiculo.marca,
        modelo: r.vehiculo.modelo,
        tipo_vehiculo: r.vehiculo.tipoVehiculo,
        capacidad_kg: r.vehiculo.capacidadKg !== null ? Number(r.vehiculo.capacidadKg) : null,
        capacidad_volumen:
          r.vehiculo.capacidadVolumen !== null ? Number(r.vehiculo.capacidadVolumen) : null,
        conductor_habitual_id: r.vehiculo.conductorHabitualId,
        activo: r.vehiculo.activo,
        observaciones: r.vehiculo.observaciones,
        creado_en: r.vehiculo.creadoEn,
        actualizado_en: r.vehiculo.actualizadoEn,
        conductor_habitual: r.conductor?.id ? r.conductor : null,
        bodega_movil: bm
          ? { id: bm.id, codigo: bm.codigo, nombre: bm.nombre, activo: bm.activo }
          : null,
        carga_activa: ca
          ? { id: ca.id, codigo: ca.codigo, fecha_salida: ca.fecha_salida }
          : null,
      };
    });

    return { items, total };
  });

  c.header('X-Total-Count', String(result.total));
  return c.json(result.items);
});

// GET /api/distribucion/vehiculos/:id
vehiculosRoutes.get('/:id', async (c) => {
  const id = parseUuidParam(c.req.param('id'));
  const found = await withDb(c.env, (db) => obtenerVehiculoDetallado(db, id));
  return c.json(found);
});

// PATCH /api/distribucion/vehiculos/:id
vehiculosRoutes.patch(
  '/:id',
  requireRoles(
    ROLES.ADMINISTRADOR_PROPIETARIO,
    ROLES.ADMINISTRADOR_SECUNDARIO,
    ROLES.OPERADOR_ALMACEN,
  ),
  async (c) => {
    const id = parseUuidParam(c.req.param('id'));
    const dto = await parseJsonBody(c, actualizarVehiculoSchema);
    const user = c.get('user')!;
    const ipOrigen = c.get('clientIp');

    const updated = await withDb(c.env, async (db) => {
      return db.transaction(async (tx) => {
        const [actual] = await tx.select().from(vehiculo).where(eq(vehiculo.id, id)).limit(1);
        if (!actual) {
          throw new AppError(404, `El vehículo con ID '${id}' no existe.`, 'VEHICLE_NOT_FOUND');
        }

        const placaFinal = dto.placa ?? actual.placa;
        if (dto.placa && dto.placa !== actual.placa) {
          const [dup] = await tx
            .select({ id: vehiculo.id })
            .from(vehiculo)
            .where(and(eq(vehiculo.placa, dto.placa), ne(vehiculo.id, id)))
            .limit(1);
          if (dup) {
            throw new AppError(
              409,
              `Ya existe otro vehículo con la placa '${dto.placa}'.`,
              'DUPLICATE_PLATE',
            );
          }
        }

        if (dto.activo === false) {
          const [enRuta] = await tx
            .select({ codigo: cargaDistribucion.codigo })
            .from(cargaDistribucion)
            .where(and(eq(cargaDistribucion.vehiculoId, id), eq(cargaDistribucion.estado, 'EN_RUTA')))
            .limit(1);
          if (enRuta) {
            throw new AppError(
              400,
              `No se puede desactivar el vehículo porque tiene la carga '${enRuta.codigo}' EN_RUTA.`,
              'VEHICLE_IN_ROUTE',
            );
          }
        }

        await tx
          .update(vehiculo)
          .set({
            placa: placaFinal,
            marca: dto.marca !== undefined ? dto.marca || null : actual.marca,
            modelo: dto.modelo !== undefined ? dto.modelo || null : actual.modelo,
            tipoVehiculo: dto.tipo_vehiculo ?? actual.tipoVehiculo,
            capacidadKg:
              dto.capacidad_kg !== undefined
                ? dto.capacidad_kg != null
                  ? dto.capacidad_kg.toFixed(2)
                  : null
                : actual.capacidadKg,
            capacidadVolumen:
              dto.capacidad_volumen !== undefined
                ? dto.capacidad_volumen != null
                  ? dto.capacidad_volumen.toFixed(2)
                  : null
                : actual.capacidadVolumen,
            conductorHabitualId:
              dto.conductor_habitual_id !== undefined
                ? dto.conductor_habitual_id || null
                : actual.conductorHabitualId,
            observaciones:
              dto.observaciones !== undefined ? dto.observaciones || null : actual.observaciones,
            activo: dto.activo !== undefined ? dto.activo : actual.activo,
          })
          .where(eq(vehiculo.id, id));

        // Sincronizar BODEGA_MOVIL dentro de la misma transacción
        await tx
          .update(ubicacion)
          .set({
            codigo: `BM-${placaFinal}`,
            nombre: `Bodega Móvil - ${placaFinal}`,
            trabajadorId:
              dto.conductor_habitual_id !== undefined
                ? dto.conductor_habitual_id || null
                : actual.conductorHabitualId,
            activo: dto.activo !== undefined ? dto.activo : actual.activo,
          })
          .where(and(eq(ubicacion.vehiculoId, id), eq(ubicacion.tipo, 'BODEGA_MOVIL')));

        await registrarAuditoria(tx, {
          entidad: 'vehiculo',
          registroId: id,
          accion: 'UPDATE',
          usuarioId: user.id,
          ipOrigen,
          valorAnterior: { placa: actual.placa, activo: actual.activo },
          valorNuevo: { placa: placaFinal, activo: dto.activo ?? actual.activo },
        });

        return obtenerVehiculoDetallado(tx, id);
      });
    });

    return c.json(updated);
  },
);

// DELETE /api/distribucion/vehiculos/:id (Desactivación lógica segura conservando historial)
vehiculosRoutes.delete(
  '/:id',
  requireRoles(
    ROLES.ADMINISTRADOR_PROPIETARIO,
    ROLES.ADMINISTRADOR_SECUNDARIO,
    ROLES.OPERADOR_ALMACEN,
  ),
  async (c) => {
    const id = parseUuidParam(c.req.param('id'));
    const user = c.get('user')!;
    const ipOrigen = c.get('clientIp');

    const result = await withDb(c.env, async (db) => {
      return db.transaction(async (tx) => {
        const [actual] = await tx.select().from(vehiculo).where(eq(vehiculo.id, id)).limit(1);
        if (!actual) {
          throw new AppError(404, `El vehículo con ID '${id}' no existe.`, 'VEHICLE_NOT_FOUND');
        }

        const [enRuta] = await tx
          .select({ codigo: cargaDistribucion.codigo })
          .from(cargaDistribucion)
          .where(and(eq(cargaDistribucion.vehiculoId, id), eq(cargaDistribucion.estado, 'EN_RUTA')))
          .limit(1);

        if (enRuta) {
          throw new AppError(
            400,
            `No se puede eliminar/desactivar el vehículo porque tiene la carga '${enRuta.codigo}' EN_RUTA.`,
            'VEHICLE_IN_ROUTE',
          );
        }

        await tx.update(vehiculo).set({ activo: false }).where(eq(vehiculo.id, id));
        await tx
          .update(ubicacion)
          .set({ activo: false })
          .where(and(eq(ubicacion.vehiculoId, id), eq(ubicacion.tipo, 'BODEGA_MOVIL')));

        await registrarAuditoria(tx, {
          entidad: 'vehiculo',
          registroId: id,
          accion: 'DELETE',
          usuarioId: user.id,
          ipOrigen,
          valorAnterior: { placa: actual.placa, activo: actual.activo },
          valorNuevo: { placa: actual.placa, activo: false },
        });

        return { id, placa: actual.placa, activo: false, mensaje: 'Vehículo desactivado correctamente.' };
      });
    });

    return c.json(result);
  },
);
