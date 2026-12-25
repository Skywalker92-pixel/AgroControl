import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { and, asc, eq, inArray, ne, type SQL } from 'drizzle-orm';
import { withDb } from '../db/client';
import { ubicacion } from '../db/schema';
import { registrarAuditoria } from '../lib/auditoria';
import { getKvJson, invalidateAlmacenesCache, putKvJson } from '../lib/kv-cache';
import { authMiddleware, requireRoles } from '../middleware/auth';
import { AppError } from '../middleware/error-handler';
import {
  parseJsonBody,
  parseQueryParams,
  parseUuidParam,
  uuidCustomSchema,
} from '../middleware/validate';
import { ROLES, type AppContext, type EnvBindings } from '../types/env';

export const TIPOS_UBICACION_ALMACEN_CREACION = ['ALMACEN', 'ZONA'] as const;
export const TIPOS_UBICACION_TODOS = ['ALMACEN', 'ZONA', 'BODEGA_MOVIL'] as const;

export type TipoUbicacion = (typeof TIPOS_UBICACION_TODOS)[number];

const optionalUuidPreprocessor = z.preprocess(
  (val) => (typeof val === 'string' && val.trim() === '' ? undefined : val),
  uuidCustomSchema.nullable().optional(),
);

export const listarAlmacenesQuerySchema = z.object({
  tipo: z.enum(TIPOS_UBICACION_TODOS, { error: 'Tipo de ubicación inválido.' }).optional(),
  padreId: uuidCustomSchema.optional(),
  padre_id: uuidCustomSchema.optional(),
  soloActivos: z.enum(['true', 'false']).optional(),
});

export const crearUbicacionSchema = z.object({
  tipo: z.enum(TIPOS_UBICACION_ALMACEN_CREACION, {
    error: 'El tipo de ubicación debe ser ALMACEN o ZONA.',
  }),
  codigo: z
    .string({ error: 'El código debe ser una cadena de texto.' })
    .trim()
    .min(1, 'El código de ubicación es obligatorio.')
    .max(30, 'El código no debe exceder los 30 caracteres.'),
  nombre: z
    .string({ error: 'El nombre debe ser una cadena de texto.' })
    .trim()
    .min(1, 'El nombre de la ubicación es obligatorio.')
    .max(100, 'El nombre no debe exceder los 100 caracteres.'),
  padre_id: optionalUuidPreprocessor,
});

export const actualizarUbicacionSchema = z.object({
  codigo: z
    .string({ error: 'El código debe ser una cadena de texto.' })
    .trim()
    .min(1, 'El código no puede estar vacío.')
    .max(30, 'El código no debe exceder los 30 caracteres.')
    .optional(),
  nombre: z
    .string({ error: 'El nombre debe ser una cadena de texto.' })
    .trim()
    .min(1, 'El nombre no puede estar vacío.')
    .max(100, 'El nombre no debe exceder los 100 caracteres.')
    .optional(),
  padre_id: optionalUuidPreprocessor,
  activo: z.boolean({ error: 'El estado activo debe ser un valor booleano.' }).optional(),
});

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

export interface AlmacenesStore {
  list(
    env: EnvBindings,
    filters: { tipo?: TipoUbicacion; padreId?: string; soloActivos: boolean },
  ): Promise<UbicacionRecord[]>;
  findById(env: EnvBindings, id: string): Promise<UbicacionRecord | null>;
  findByCodigo(
    env: EnvBindings,
    codigo: string,
    excludeId?: string,
  ): Promise<UbicacionRecord | null>;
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

export const drizzleAlmacenesStore: AlmacenesStore = {
  async list(env, filters) {
    return withDb(env, async (db) => {
      const conditions: SQL[] = [];
      if (filters.tipo) conditions.push(eq(ubicacion.tipo, filters.tipo));
      if (filters.padreId) conditions.push(eq(ubicacion.padreId, filters.padreId));
      if (filters.soloActivos) conditions.push(eq(ubicacion.activo, true));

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
          padre = { ...parentRows[0], tipo: parentRows[0].tipo as TipoUbicacion };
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

      const rows = await db.select().from(ubicacion).where(whereClause).limit(1);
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

export function createAlmacenesRoutes(store: AlmacenesStore = drizzleAlmacenesStore) {
  const router = new Hono<AppContext>();

  router.use('*', authMiddleware);

  // Invalida automáticamente el caché KV tras cualquier escritura exitosa
  router.use('*', async (c, next) => {
    await next();
    if (c.req.method !== 'GET' && c.req.method !== 'HEAD' && c.res.status < 400) {
      await invalidateAlmacenesCache(c.env);
    }
  });

  router.get('/', async (c) => {
    const query = parseQueryParams(c, listarAlmacenesQuerySchema);
    const padreId = query.padreId ?? query.padre_id;
    const soloActivos = query.soloActivos === 'true';

    const cacheKey = !padreId
      ? query.tipo
        ? `cache:almacenes:tipo:${query.tipo}:${soloActivos ? 'active' : 'all'}`
        : `cache:almacenes:${soloActivos ? 'active' : 'all'}`
      : null;

    if (cacheKey) {
      const cached = await getKvJson<ReturnType<typeof serializeUbicacion>[]>(c.env, cacheKey);
      if (cached) {
        c.header('X-Cache', 'HIT');
        return c.json(cached);
      }
    }

    const items = await store.list(c.env, {
      tipo: query.tipo,
      padreId,
      soloActivos,
    });

    const serialized = items.map(serializeUbicacion);
    if (cacheKey) {
      await putKvJson(c.env, cacheKey, serialized, 120);
      c.header('X-Cache', 'MISS');
    }

    return c.json(serialized);
  });

  router.get('/:id', async (c) => {
    const id = parseUuidParam(c.req.param('id'));
    const found = await store.findById(c.env, id);
    if (!found) {
      throw new AppError(404, `Ubicación con ID '${id}' no encontrada.`, 'UBICACION_NOT_FOUND');
    }

    return c.json(serializeUbicacion(found));
  });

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
        const padre = await store.findById(c.env, dto.padre_id);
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
      const duplicate = await store.findByCodigo(c.env, codigoNorm);
      if (duplicate) {
        throw new AppError(
          409,
          `Ya existe una ubicación con el código '${codigoNorm}'.`,
          'UBICACION_CODE_CONFLICT',
        );
      }

      const created = await store.create(c.env, {
        tipo: dto.tipo,
        codigo: codigoNorm,
        nombre: dto.nombre.trim(),
        padreId: dto.tipo === 'ZONA' ? dto.padre_id ?? null : null,
        actorId: actor.id,
        ipOrigen: clientIp,
      });

      return c.json(serializeUbicacion({ ...created, padre: padreSummary }), 201);
    },
  );

  const updateHandler = async (c: Context<AppContext>) => {
    const id = parseUuidParam(c.req.param('id'));
    const actor = c.get('user')!;
    const clientIp = c.get('clientIp') ?? '127.0.0.1';
    const dto = await parseJsonBody(c, actualizarUbicacionSchema);

    const actual = await store.findById(c.env, id);
    if (!actual) {
      throw new AppError(404, `Ubicación con ID '${id}' no encontrada.`, 'UBICACION_NOT_FOUND');
    }

    const nextCodigo = dto.codigo ? dto.codigo.trim().toUpperCase() : actual.codigo;
    if (dto.codigo) {
      const duplicate = await store.findByCodigo(c.env, nextCodigo, id);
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
        const padre = await store.findById(c.env, dto.padre_id);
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

    const updated = await store.update(c.env, {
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

export const almacenesRoutes = createAlmacenesRoutes();
