import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { and, asc, eq, ilike, inArray, ne, or, sql, type SQL } from 'drizzle-orm';
import { withDb } from '../db/client';
import {
  categoria,
  cliente,
  listaPrecio,
  precioProducto,
  presentacion,
  producto,
} from '../db/schema';
import { registrarAuditoria } from '../lib/auditoria';
import { getKvJson, invalidateCatalogoCache, putKvJson } from '../lib/kv-cache';
import { authMiddleware, requireRoles } from '../middleware/auth';
import { AppError } from '../middleware/error-handler';
import {
  parseJsonBody,
  parseQueryParams,
  parseUuidParam,
  uuidCustomSchema,
} from '../middleware/validate';
import { ROLES, type AppContext } from '../types/env';

export const UNIDADES_BASE = [
  'botella',
  'saco',
  'unidad',
  'kg',
  'litro',
  'gramo',
] as const;

// ── Schemas: Categorías ───────────────────────────────────────────────────────
export const listarCategoriasQuerySchema = z.object({
  soloActivos: z.enum(['true', 'false']).optional(),
});

export const crearCategoriaSchema = z.object({
  codigo: z
    .string({ error: 'El código de categoría es obligatorio.' })
    .trim()
    .min(1, 'El código de categoría es obligatorio.')
    .max(30, 'El código no debe exceder 30 caracteres.'),
  nombre: z
    .string({ error: 'El nombre de categoría es obligatorio.' })
    .trim()
    .min(2, 'El nombre debe tener al menos 2 caracteres.')
    .max(100, 'El nombre no debe exceder 100 caracteres.'),
  descripcion: z.string().trim().max(500).nullable().optional(),
});

export const actualizarCategoriaSchema = z.object({
  codigo: z.string().trim().min(1).max(30).optional(),
  nombre: z.string().trim().min(2).max(100).optional(),
  descripcion: z.string().trim().max(500).nullable().optional(),
  activo: z.boolean().optional(),
});

// ── Schemas: Productos ────────────────────────────────────────────────────────
export const listarProductosQuerySchema = z.object({
  categoriaId: uuidCustomSchema.optional(),
  categoria_id: uuidCustomSchema.optional(),
  busqueda: z.string().trim().optional(),
  soloActivos: z.enum(['true', 'false']).optional(),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
});

export const crearProductoSchema = z.object({
  codigo_interno: z
    .string({ error: 'El código interno es obligatorio.' })
    .trim()
    .min(1, 'El código interno es obligatorio.')
    .max(30, 'El código interno no debe exceder 30 caracteres.'),
  codigo_barras: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
    z.string().trim().max(50).nullable().optional(),
  ),
  nombre: z
    .string({ error: 'El nombre del producto es obligatorio.' })
    .trim()
    .min(2, 'El nombre del producto debe tener al menos 2 caracteres.')
    .max(150, 'El nombre no debe exceder 150 caracteres.'),
  descripcion: z.string().trim().max(1000).nullable().optional(),
  categoria_id: uuidCustomSchema,
  unidad_base: z.preprocess(
    (v) => (typeof v === 'string' ? v.trim().toLowerCase() : v),
    z.enum(UNIDADES_BASE, {
      error: `La unidad base debe ser una de: ${UNIDADES_BASE.join(', ')}.`,
    }),
  ),
  stock_minimo: z.coerce.number().min(0, 'El stock mínimo no puede ser negativo.').optional().default(10),
});

export const actualizarProductoSchema = z.object({
  codigo_interno: z.string().trim().min(1).max(30).optional(),
  codigo_barras: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
    z.string().trim().max(50).nullable().optional(),
  ),
  nombre: z.string().trim().min(2).max(150).optional(),
  descripcion: z.string().trim().max(1000).nullable().optional(),
  categoria_id: uuidCustomSchema.optional(),
  unidad_base: z
    .preprocess(
      (v) => (typeof v === 'string' ? v.trim().toLowerCase() : v),
      z.enum(UNIDADES_BASE),
    )
    .optional(),
  stock_minimo: z.coerce.number().min(0, 'El stock mínimo no puede ser negativo.').optional(),
  activo: z.boolean().optional(),
});

// ── Schemas: Presentaciones ───────────────────────────────────────────────────
export const listarPresentacionesQuerySchema = z.object({
  producto_id: uuidCustomSchema.optional(),
  productoId: uuidCustomSchema.optional(),
  soloActivos: z.enum(['true', 'false']).optional(),
});

export const crearPresentacionBodySchema = z.object({
  producto_id: uuidCustomSchema.optional(),
  nombre: z
    .string({ error: 'El nombre de la presentación es obligatorio.' })
    .trim()
    .min(1, 'El nombre de la presentación es obligatorio.')
    .max(50, 'El nombre no debe exceder 50 caracteres.'),
  factor: z.coerce
    .number({ error: 'El factor de conversión debe ser numérico.' })
    .gt(0, 'El factor de conversión debe ser mayor a cero.'),
});

export const actualizarPresentacionSchema = z.object({
  nombre: z.string().trim().min(1).max(50).optional(),
  factor: z.coerce.number().gt(0, 'El factor de conversión debe ser mayor a cero.').optional(),
  activo: z.boolean().optional(),
});

export const calcularConversionSchema = z.object({
  producto_id: uuidCustomSchema,
  presentacion_id: uuidCustomSchema.nullable().optional(),
  cantidad_presentacion: z.coerce.number().min(0).optional().default(0),
  unidades_sueltas: z.coerce.number().min(0).optional().default(0),
});

// ── Schemas: Listas de Precio y Precios ───────────────────────────────────────
export const listarListasPrecioQuerySchema = z.object({
  soloActivos: z.enum(['true', 'false']).optional(),
});

export const crearListaPrecioSchema = z.object({
  codigo: z.string().trim().min(1, 'El código es obligatorio.').max(30),
  nombre: z.string().trim().min(2, 'El nombre es obligatorio.').max(100),
  descripcion: z.string().trim().max(500).nullable().optional(),
});

export const actualizarListaPrecioSchema = z.object({
  codigo: z.string().trim().min(1).max(30).optional(),
  nombre: z.string().trim().min(2).max(100).optional(),
  descripcion: z.string().trim().max(500).nullable().optional(),
  activo: z.boolean().optional(),
});

export const asignarPrecioSchema = z.object({
  producto_id: uuidCustomSchema,
  lista_precio_id: uuidCustomSchema,
  precio: z.coerce
    .number({ error: 'El precio debe ser numérico.' })
    .min(0, 'El precio no puede ser negativo.'),
});

// ── Serializadores snake_case ─────────────────────────────────────────────────
function formatCategoria(row: typeof categoria.$inferSelect) {
  return {
    id: row.id,
    codigo: row.codigo,
    nombre: row.nombre,
    descripcion: row.descripcion,
    activo: row.activo,
    creado_en: row.creadoEn,
    actualizado_en: row.actualizadoEn,
  };
}

function formatPresentacion(row: typeof presentacion.$inferSelect) {
  return {
    id: row.id,
    producto_id: row.productoId,
    nombre: row.nombre,
    factor: Number(row.factor),
    activo: row.activo,
    creado_en: row.creadoEn,
    actualizado_en: row.actualizadoEn,
  };
}

function formatListaPrecio(row: typeof listaPrecio.$inferSelect) {
  return {
    id: row.id,
    codigo: row.codigo,
    nombre: row.nombre,
    descripcion: row.descripcion,
    activo: row.activo,
    creado_en: row.creadoEn,
    actualizado_en: row.actualizadoEn,
  };
}

export const catalogoRoutes = new Hono<AppContext>();

for (const prefix of [
  '/categorias',
  '/categorias/*',
  '/productos',
  '/productos/*',
  '/presentaciones',
  '/presentaciones/*',
  '/listas-precio',
  '/listas-precio/*',
  '/precios',
  '/precios/*',
]) {
  catalogoRoutes.use(prefix, authMiddleware);
}

const catalogoWriteRoles = requireRoles(
  ROLES.ADMINISTRADOR_PROPIETARIO,
  ROLES.ADMINISTRADOR_SECUNDARIO,
  ROLES.OPERADOR_ALMACEN,
);

const preciosAdminRoles = requireRoles(
  ROLES.ADMINISTRADOR_PROPIETARIO,
  ROLES.ADMINISTRADOR_SECUNDARIO,
);

catalogoRoutes.use('*', async (c, next) => {
  await next();
  if (c.req.method !== 'GET' && c.req.method !== 'HEAD' && c.res.status < 400) {
    await invalidateCatalogoCache(c.env);
  }
});

// ============================================================================
// 1. CATEGORÍAS (/categorias)
// ============================================================================
catalogoRoutes.get('/categorias', async (c) => {
  const query = parseQueryParams(c, listarCategoriasQuerySchema);
  const soloActivos = query.soloActivos === 'true';
  const cacheKey = `cache:catalogo:categorias:${soloActivos ? 'active' : 'all'}`;

  const cached = await getKvJson<ReturnType<typeof formatCategoria>[]>(c.env, cacheKey);
  if (cached) {
    c.header('X-Cache', 'HIT');
    return c.json(cached);
  }

  const rows = await withDb(c.env, async (db) => {
    return db
      .select()
      .from(categoria)
      .where(soloActivos ? eq(categoria.activo, true) : undefined)
      .orderBy(asc(categoria.nombre));
  });

  const formatted = rows.map(formatCategoria);
  await putKvJson(c.env, cacheKey, formatted, 120);
  c.header('X-Cache', 'MISS');

  return c.json(formatted);
});

catalogoRoutes.get('/categorias/:id', async (c) => {
  const id = parseUuidParam(c.req.param('id'));

  const result = await withDb(c.env, async (db) => {
    const [cat] = await db.select().from(categoria).where(eq(categoria.id, id)).limit(1);
    if (!cat) return null;

    const prods = await db
      .select({
        id: producto.id,
        codigo_interno: producto.codigoInterno,
        nombre: producto.nombre,
        unidad_base: producto.unidadBase,
        activo: producto.activo,
      })
      .from(producto)
      .where(eq(producto.categoriaId, id))
      .orderBy(asc(producto.nombre));

    return { ...formatCategoria(cat), producto: prods };
  });

  if (!result) {
    throw new AppError(404, `Categoría con ID '${id}' no encontrada.`, 'CATEGORIA_NOT_FOUND');
  }

  return c.json(result);
});

catalogoRoutes.post('/categorias', catalogoWriteRoles, async (c) => {
  const actor = c.get('user')!;
  const clientIp = c.get('clientIp') ?? '127.0.0.1';
  const dto = await parseJsonBody(c, crearCategoriaSchema);
  const codigoNorm = dto.codigo.trim().toUpperCase();

  const created = await withDb(c.env, async (db) => {
    return db.transaction(async (tx) => {
      const [dup] = await tx
        .select({ id: categoria.id })
        .from(categoria)
        .where(eq(categoria.codigo, codigoNorm))
        .limit(1);

      if (dup) {
        throw new AppError(
          409,
          `Ya existe una categoría con el código '${codigoNorm}'.`,
          'CATEGORIA_CODE_CONFLICT',
        );
      }

      const [inserted] = await tx
        .insert(categoria)
        .values({
          codigo: codigoNorm,
          nombre: dto.nombre.trim(),
          descripcion: dto.descripcion?.trim() || null,
          activo: true,
        })
        .returning();

      await registrarAuditoria(tx, {
        entidad: 'categoria',
        registroId: inserted.id,
        accion: 'INSERT',
        usuarioId: actor.id,
        ipOrigen: clientIp,
        valorNuevo: {
          codigo: inserted.codigo,
          nombre: inserted.nombre,
        },
      });

      return inserted;
    });
  });

  return c.json(formatCategoria(created), 201);
});

const updateCategoriaHandler = async (c: Context<AppContext>) => {
  const id = parseUuidParam(c.req.param('id'));
  const actor = c.get('user')!;
  const clientIp = c.get('clientIp') ?? '127.0.0.1';
  const dto = await parseJsonBody(c, actualizarCategoriaSchema);

  const updated = await withDb(c.env, async (db) => {
    return db.transaction(async (tx) => {
      const [actual] = await tx.select().from(categoria).where(eq(categoria.id, id)).limit(1);
      if (!actual) {
        throw new AppError(404, `Categoría con ID '${id}' no encontrada.`, 'CATEGORIA_NOT_FOUND');
      }

      const nextCodigo = dto.codigo ? dto.codigo.trim().toUpperCase() : actual.codigo;
      if (dto.codigo) {
        const [dup] = await tx
          .select({ id: categoria.id })
          .from(categoria)
          .where(and(eq(categoria.codigo, nextCodigo), ne(categoria.id, id)))
          .limit(1);

        if (dup) {
          throw new AppError(
            409,
            `Ya existe otra categoría con el código '${nextCodigo}'.`,
            'CATEGORIA_CODE_CONFLICT',
          );
        }
      }

      const [saved] = await tx
        .update(categoria)
        .set({
          codigo: nextCodigo,
          nombre: dto.nombre ? dto.nombre.trim() : actual.nombre,
          descripcion:
            dto.descripcion !== undefined ? dto.descripcion?.trim() || null : actual.descripcion,
          activo: dto.activo !== undefined ? dto.activo : actual.activo,
          actualizadoEn: new Date(),
        })
        .where(eq(categoria.id, id))
        .returning();

      await registrarAuditoria(tx, {
        entidad: 'categoria',
        registroId: id,
        accion: 'UPDATE',
        usuarioId: actor.id,
        ipOrigen: clientIp,
        valorAnterior: {
          codigo: actual.codigo,
          nombre: actual.nombre,
          activo: actual.activo,
        },
        valorNuevo: {
          codigo: saved.codigo,
          nombre: saved.nombre,
          activo: saved.activo,
        },
      });

      return saved;
    });
  });

  return c.json(formatCategoria(updated));
};

catalogoRoutes.put('/categorias/:id', catalogoWriteRoles, updateCategoriaHandler);
catalogoRoutes.patch('/categorias/:id', catalogoWriteRoles, updateCategoriaHandler);

// ============================================================================
// 2. PRODUCTOS (/productos)
// ============================================================================
catalogoRoutes.get('/productos', async (c) => {
  const query = parseQueryParams(c, listarProductosQuerySchema);
  const categoriaId = query.categoriaId ?? query.categoria_id;
  const busqueda = query.busqueda?.trim();
  const soloActivos = query.soloActivos === 'true';

  const isCacheable =
    !categoriaId && !busqueda && query.page === undefined && query.limit === undefined;
  const cacheKey = isCacheable
    ? `cache:catalogo:productos:${soloActivos ? 'active' : 'all'}`
    : null;

  if (cacheKey) {
    const cached = await getKvJson<{ total: number; items: unknown[] }>(c.env, cacheKey);
    if (cached) {
      c.header('X-Total-Count', String(cached.total));
      c.header('X-Cache', 'HIT');
      return c.json(cached.items);
    }
  }

  const result = await withDb(c.env, async (db) => {
    const conditions: SQL[] = [];
    if (categoriaId) {
      conditions.push(eq(producto.categoriaId, categoriaId));
    }
    if (soloActivos) {
      conditions.push(eq(producto.activo, true));
    }
    if (busqueda) {
      const pattern = `%${busqueda}%`;
      conditions.push(
        or(
          ilike(producto.codigoInterno, pattern),
          ilike(producto.nombre, pattern),
          ilike(producto.codigoBarras, pattern),
          ilike(producto.descripcion, pattern),
        )!,
      );
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [{ total }] = await db
      .select({ total: sql<number>`count(*)::int` })
      .from(producto)
      .where(whereClause);

    const baseQuery = db
      .select({
        prod: producto,
        cat: {
          id: categoria.id,
          codigo: categoria.codigo,
          nombre: categoria.nombre,
        },
      })
      .from(producto)
      .innerJoin(categoria, eq(producto.categoriaId, categoria.id))
      .where(whereClause)
      .orderBy(asc(producto.nombre));

    const rows =
      query.limit !== undefined
        ? await baseQuery
            .limit(query.limit)
            .offset(((query.page ?? 1) - 1) * query.limit)
        : await baseQuery;

    if (rows.length === 0) {
      return { total: Number(total ?? 0), items: [] };
    }

    const prodIds = rows.map((r) => r.prod.id);

    const [presRows, priceRows] = await Promise.all([
      db
        .select()
        .from(presentacion)
        .where(and(inArray(presentacion.productoId, prodIds), eq(presentacion.activo, true)))
        .orderBy(asc(presentacion.factor)),
      db
        .select({
          id: precioProducto.id,
          productoId: precioProducto.productoId,
          listaPrecioId: precioProducto.listaPrecioId,
          precio: precioProducto.precio,
          listaCodigo: listaPrecio.codigo,
          listaNombre: listaPrecio.nombre,
        })
        .from(precioProducto)
        .innerJoin(listaPrecio, eq(precioProducto.listaPrecioId, listaPrecio.id))
        .where(and(inArray(precioProducto.productoId, prodIds), eq(listaPrecio.activo, true)))
        .orderBy(asc(listaPrecio.nombre)),
    ]);

    const presByProd = new Map<string, ReturnType<typeof formatPresentacion>[]>();
    for (const pr of presRows) {
      const list = presByProd.get(pr.productoId) ?? [];
      list.push(formatPresentacion(pr));
      presByProd.set(pr.productoId, list);
    }

    const pricesByProd = new Map<
      string,
      Array<{
        id: string;
        lista_precio_id: string;
        lista_codigo: string;
        lista_nombre: string;
        precio: number;
      }>
    >();
    for (const pp of priceRows) {
      const list = pricesByProd.get(pp.productoId) ?? [];
      list.push({
        id: pp.id,
        lista_precio_id: pp.listaPrecioId,
        lista_codigo: pp.listaCodigo,
        lista_nombre: pp.listaNombre,
        precio: Number(pp.precio),
      });
      pricesByProd.set(pp.productoId, list);
    }

    const items = rows.map(({ prod, cat }) => ({
      id: prod.id,
      codigo_interno: prod.codigoInterno,
      codigo_barras: prod.codigoBarras,
      nombre: prod.nombre,
      descripcion: prod.descripcion,
      categoria_id: prod.categoriaId,
      unidad_base: prod.unidadBase,
      stock_minimo: Number(prod.stockMinimo),
      activo: prod.activo,
      creado_en: prod.creadoEn,
      actualizado_en: prod.actualizadoEn,
      categoria: cat,
      presentacion: presByProd.get(prod.id) ?? [],
      precios: pricesByProd.get(prod.id) ?? [],
    }));

    return { total: Number(total ?? 0), items };
  });

  if (cacheKey) {
    await putKvJson(c.env, cacheKey, result, 90);
    c.header('X-Cache', 'MISS');
  }

  c.header('X-Total-Count', String(result.total));
  if (query.page !== undefined) c.header('X-Page', String(query.page));
  if (query.limit !== undefined) c.header('X-Limit', String(query.limit));

  return c.json(result.items);
});

catalogoRoutes.get('/productos/:id', async (c) => {
  const id = parseUuidParam(c.req.param('id'));

  const found = await withDb(c.env, async (db) => {
    const [row] = await db
      .select({
        prod: producto,
        cat: categoria,
      })
      .from(producto)
      .innerJoin(categoria, eq(producto.categoriaId, categoria.id))
      .where(eq(producto.id, id))
      .limit(1);

    if (!row) return null;

    const [presRows, priceRows] = await Promise.all([
      db
        .select()
        .from(presentacion)
        .where(and(eq(presentacion.productoId, id), eq(presentacion.activo, true)))
        .orderBy(asc(presentacion.factor)),
      db
        .select({
          pp: precioProducto,
          lp: listaPrecio,
        })
        .from(precioProducto)
        .innerJoin(listaPrecio, eq(precioProducto.listaPrecioId, listaPrecio.id))
        .where(eq(precioProducto.productoId, id)),
    ]);

    return {
      id: row.prod.id,
      codigo_interno: row.prod.codigoInterno,
      codigo_barras: row.prod.codigoBarras,
      nombre: row.prod.nombre,
      descripcion: row.prod.descripcion,
      categoria_id: row.prod.categoriaId,
      unidad_base: row.prod.unidadBase,
      stock_minimo: Number(row.prod.stockMinimo),
      activo: row.prod.activo,
      creado_en: row.prod.creadoEn,
      actualizado_en: row.prod.actualizadoEn,
      categoria: formatCategoria(row.cat),
      presentacion: presRows.map(formatPresentacion),
      precio_producto: priceRows.map(({ pp, lp }) => ({
        id: pp.id,
        lista_precio_id: pp.listaPrecioId,
        producto_id: pp.productoId,
        precio: Number(pp.precio),
        lista_precio: formatListaPrecio(lp),
      })),
      precios: priceRows.map(({ pp, lp }) => ({
        id: pp.id,
        lista_precio_id: pp.listaPrecioId,
        lista_codigo: lp.codigo,
        lista_nombre: lp.nombre,
        precio: Number(pp.precio),
      })),
    };
  });

  if (!found) {
    throw new AppError(404, `Producto con ID '${id}' no encontrado.`, 'PRODUCTO_NOT_FOUND');
  }

  return c.json(found);
});

catalogoRoutes.post('/productos', catalogoWriteRoles, async (c) => {
  const actor = c.get('user')!;
  const clientIp = c.get('clientIp') ?? '127.0.0.1';
  const dto = await parseJsonBody(c, crearProductoSchema);

  const codigoNorm = dto.codigo_interno.trim().toUpperCase();
  const barrasNorm = dto.codigo_barras?.trim() || null;

  const created = await withDb(c.env, async (db) => {
    return db.transaction(async (tx) => {
      const [cat] = await tx
        .select({ id: categoria.id, codigo: categoria.codigo, nombre: categoria.nombre })
        .from(categoria)
        .where(eq(categoria.id, dto.categoria_id))
        .limit(1);

      if (!cat) {
        throw new AppError(
          404,
          `La categoría con ID '${dto.categoria_id}' no existe.`,
          'CATEGORIA_NOT_FOUND',
        );
      }

      const [dupCode] = await tx
        .select({ id: producto.id })
        .from(producto)
        .where(eq(producto.codigoInterno, codigoNorm))
        .limit(1);

      if (dupCode) {
        throw new AppError(
          409,
          `Ya existe un producto con el código interno '${codigoNorm}'.`,
          'PRODUCTO_CODE_CONFLICT',
        );
      }

      if (barrasNorm) {
        const [dupBar] = await tx
          .select({ id: producto.id })
          .from(producto)
          .where(eq(producto.codigoBarras, barrasNorm))
          .limit(1);

        if (dupBar) {
          throw new AppError(
            409,
            `Ya existe un producto con el código de barras '${barrasNorm}'.`,
            'PRODUCTO_BARCODE_CONFLICT',
          );
        }
      }

      const [inserted] = await tx
        .insert(producto)
        .values({
          codigoInterno: codigoNorm,
          codigoBarras: barrasNorm,
          nombre: dto.nombre.trim(),
          descripcion: dto.descripcion?.trim() || null,
          categoriaId: dto.categoria_id,
          unidadBase: dto.unidad_base,
          stockMinimo: String(dto.stock_minimo ?? 10),
          activo: true,
        })
        .returning();

      await registrarAuditoria(tx, {
        entidad: 'producto',
        registroId: inserted.id,
        accion: 'INSERT',
        usuarioId: actor.id,
        ipOrigen: clientIp,
        valorNuevo: {
          codigo_interno: inserted.codigoInterno,
          nombre: inserted.nombre,
          categoria_id: inserted.categoriaId,
          unidad_base: inserted.unidadBase,
          stock_minimo: Number(inserted.stockMinimo),
        },
      });

      return { inserted, cat };
    });
  });

  return c.json(
    {
      id: created.inserted.id,
      codigo_interno: created.inserted.codigoInterno,
      codigo_barras: created.inserted.codigoBarras,
      nombre: created.inserted.nombre,
      descripcion: created.inserted.descripcion,
      categoria_id: created.inserted.categoriaId,
      unidad_base: created.inserted.unidadBase,
      stock_minimo: Number(created.inserted.stockMinimo),
      activo: created.inserted.activo,
      creado_en: created.inserted.creadoEn,
      actualizado_en: created.inserted.actualizadoEn,
      categoria: created.cat,
    },
    201,
  );
});

const updateProductoHandler = async (c: Context<AppContext>) => {
  const id = parseUuidParam(c.req.param('id'));
  const actor = c.get('user')!;
  const clientIp = c.get('clientIp') ?? '127.0.0.1';
  const dto = await parseJsonBody(c, actualizarProductoSchema);

  const updated = await withDb(c.env, async (db) => {
    return db.transaction(async (tx) => {
      const [actual] = await tx.select().from(producto).where(eq(producto.id, id)).limit(1);
      if (!actual) {
        throw new AppError(404, `Producto con ID '${id}' no encontrado.`, 'PRODUCTO_NOT_FOUND');
      }

      if (dto.categoria_id) {
        const [cat] = await tx
          .select({ id: categoria.id })
          .from(categoria)
          .where(eq(categoria.id, dto.categoria_id))
          .limit(1);
        if (!cat) {
          throw new AppError(
            404,
            `La categoría con ID '${dto.categoria_id}' no existe.`,
            'CATEGORIA_NOT_FOUND',
          );
        }
      }

      const nextCodigo = dto.codigo_interno
        ? dto.codigo_interno.trim().toUpperCase()
        : actual.codigoInterno;

      if (dto.codigo_interno) {
        const [dup] = await tx
          .select({ id: producto.id })
          .from(producto)
          .where(and(eq(producto.codigoInterno, nextCodigo), ne(producto.id, id)))
          .limit(1);
        if (dup) {
          throw new AppError(
            409,
            `Ya existe otro producto con el código interno '${nextCodigo}'.`,
            'PRODUCTO_CODE_CONFLICT',
          );
        }
      }

      const nextBarras =
        dto.codigo_barras !== undefined ? dto.codigo_barras?.trim() || null : actual.codigoBarras;

      if (dto.codigo_barras && nextBarras) {
        const [dupBar] = await tx
          .select({ id: producto.id })
          .from(producto)
          .where(and(eq(producto.codigoBarras, nextBarras), ne(producto.id, id)))
          .limit(1);
        if (dupBar) {
          throw new AppError(
            409,
            `Ya existe otro producto con el código de barras '${nextBarras}'.`,
            'PRODUCTO_BARCODE_CONFLICT',
          );
        }
      }

      const [saved] = await tx
        .update(producto)
        .set({
          codigoInterno: nextCodigo,
          codigoBarras: nextBarras,
          nombre: dto.nombre ? dto.nombre.trim() : actual.nombre,
          descripcion:
            dto.descripcion !== undefined ? dto.descripcion?.trim() || null : actual.descripcion,
          categoriaId: dto.categoria_id ?? actual.categoriaId,
          unidadBase: dto.unidad_base ?? actual.unidadBase,
          stockMinimo:
            dto.stock_minimo !== undefined ? String(dto.stock_minimo) : actual.stockMinimo,
          activo: dto.activo !== undefined ? dto.activo : actual.activo,
          actualizadoEn: new Date(),
        })
        .where(eq(producto.id, id))
        .returning();

      await registrarAuditoria(tx, {
        entidad: 'producto',
        registroId: id,
        accion: 'UPDATE',
        usuarioId: actor.id,
        ipOrigen: clientIp,
        valorAnterior: {
          nombre: actual.nombre,
          activo: actual.activo,
          unidad_base: actual.unidadBase,
          stock_minimo: Number(actual.stockMinimo),
        },
        valorNuevo: {
          nombre: saved.nombre,
          activo: saved.activo,
          unidad_base: saved.unidadBase,
          stock_minimo: Number(saved.stockMinimo),
        },
      });

      return saved;
    });
  });

  return c.json({
    id: updated.id,
    codigo_interno: updated.codigoInterno,
    codigo_barras: updated.codigoBarras,
    nombre: updated.nombre,
    descripcion: updated.descripcion,
    categoria_id: updated.categoriaId,
    unidad_base: updated.unidadBase,
    stock_minimo: Number(updated.stockMinimo),
    activo: updated.activo,
    creado_en: updated.creadoEn,
    actualizado_en: updated.actualizadoEn,
  });
};

catalogoRoutes.put('/productos/:id', catalogoWriteRoles, updateProductoHandler);
catalogoRoutes.patch('/productos/:id', catalogoWriteRoles, updateProductoHandler);

// ============================================================================
// 3. PRESENTACIONES (/productos/:productoId/presentaciones y /presentaciones)
// ============================================================================
catalogoRoutes.get('/productos/:productoId/presentaciones', async (c) => {
  const productoId = parseUuidParam(c.req.param('productoId'), 'productoId');

  const rows = await withDb(c.env, async (db) => {
    return db
      .select()
      .from(presentacion)
      .where(and(eq(presentacion.productoId, productoId), eq(presentacion.activo, true)))
      .orderBy(asc(presentacion.factor));
  });

  return c.json(rows.map(formatPresentacion));
});

catalogoRoutes.get('/presentaciones', async (c) => {
  const query = parseQueryParams(c, listarPresentacionesQuerySchema);
  const prodId = query.producto_id ?? query.productoId;
  const soloActivos = query.soloActivos !== 'false';

  const rows = await withDb(c.env, async (db) => {
    const conditions: SQL[] = [];
    if (prodId) conditions.push(eq(presentacion.productoId, prodId));
    if (soloActivos) conditions.push(eq(presentacion.activo, true));

    return db
      .select()
      .from(presentacion)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(asc(presentacion.factor));
  });

  return c.json(rows.map(formatPresentacion));
});

const crearPresentacionHandler = async (c: Context<AppContext>, paramProdId?: string) => {
  const actor = c.get('user')!;
  const clientIp = c.get('clientIp') ?? '127.0.0.1';
  const dto = await parseJsonBody(c, crearPresentacionBodySchema);
  const productoId = paramProdId ?? dto.producto_id;

  if (!productoId) {
    throw new AppError(400, "El campo 'producto_id' es obligatorio.", 'VALIDATION_ERROR');
  }

  const nombreNorm = dto.nombre.trim();

  const created = await withDb(c.env, async (db) => {
    return db.transaction(async (tx) => {
      const [prod] = await tx
        .select({ id: producto.id, nombre: producto.nombre })
        .from(producto)
        .where(eq(producto.id, productoId))
        .limit(1);

      if (!prod) {
        throw new AppError(
          404,
          `El producto con ID '${productoId}' no existe.`,
          'PRODUCTO_NOT_FOUND',
        );
      }

      const [dup] = await tx
        .select({ id: presentacion.id })
        .from(presentacion)
        .where(
          and(
            eq(presentacion.productoId, productoId),
            sql`lower(${presentacion.nombre}) = lower(${nombreNorm})`,
          ),
        )
        .limit(1);

      if (dup) {
        throw new AppError(
          409,
          `Ya existe la presentación '${nombreNorm}' para el producto '${prod.nombre}'.`,
          'PRESENTACION_CONFLICT',
        );
      }

      const [inserted] = await tx
        .insert(presentacion)
        .values({
          productoId,
          nombre: nombreNorm,
          factor: String(dto.factor),
          activo: true,
        })
        .returning();

      await registrarAuditoria(tx, {
        entidad: 'presentacion',
        registroId: inserted.id,
        accion: 'INSERT',
        usuarioId: actor.id,
        ipOrigen: clientIp,
        valorNuevo: {
          producto_id: productoId,
          nombre: inserted.nombre,
          factor: Number(inserted.factor),
        },
      });

      return inserted;
    });
  });

  return c.json(formatPresentacion(created), 201);
};

catalogoRoutes.post('/productos/:productoId/presentaciones', catalogoWriteRoles, async (c) => {
  const productoId = parseUuidParam(c.req.param('productoId'), 'productoId');
  return crearPresentacionHandler(c, productoId);
});

catalogoRoutes.post('/presentaciones', catalogoWriteRoles, async (c) => {
  return crearPresentacionHandler(c);
});

const updatePresentacionHandler = async (c: Context<AppContext>) => {
  const id = parseUuidParam(c.req.param('id'));
  const actor = c.get('user')!;
  const clientIp = c.get('clientIp') ?? '127.0.0.1';
  const dto = await parseJsonBody(c, actualizarPresentacionSchema);

  const updated = await withDb(c.env, async (db) => {
    return db.transaction(async (tx) => {
      const [actual] = await tx.select().from(presentacion).where(eq(presentacion.id, id)).limit(1);
      if (!actual) {
        throw new AppError(
          404,
          `Presentación con ID '${id}' no encontrada.`,
          'PRESENTACION_NOT_FOUND',
        );
      }

      const nextNombre = dto.nombre ? dto.nombre.trim() : actual.nombre;
      if (dto.nombre) {
        const [dup] = await tx
          .select({ id: presentacion.id })
          .from(presentacion)
          .where(
            and(
              eq(presentacion.productoId, actual.productoId),
              sql`lower(${presentacion.nombre}) = lower(${nextNombre})`,
              ne(presentacion.id, id),
            ),
          )
          .limit(1);

        if (dup) {
          throw new AppError(
            409,
            `Ya existe otra presentación '${nextNombre}' para este producto.`,
            'PRESENTACION_CONFLICT',
          );
        }
      }

      const [saved] = await tx
        .update(presentacion)
        .set({
          nombre: nextNombre,
          factor: dto.factor !== undefined ? String(dto.factor) : actual.factor,
          activo: dto.activo !== undefined ? dto.activo : actual.activo,
          actualizadoEn: new Date(),
        })
        .where(eq(presentacion.id, id))
        .returning();

      await registrarAuditoria(tx, {
        entidad: 'presentacion',
        registroId: id,
        accion: 'UPDATE',
        usuarioId: actor.id,
        ipOrigen: clientIp,
        valorAnterior: {
          nombre: actual.nombre,
          factor: Number(actual.factor),
          activo: actual.activo,
        },
        valorNuevo: {
          nombre: saved.nombre,
          factor: Number(saved.factor),
          activo: saved.activo,
        },
      });

      return saved;
    });
  });

  return c.json(formatPresentacion(updated));
};

catalogoRoutes.put('/presentaciones/:id', catalogoWriteRoles, updatePresentacionHandler);
catalogoRoutes.patch('/presentaciones/:id', catalogoWriteRoles, updatePresentacionHandler);

catalogoRoutes.post('/presentaciones/calcular-conversion', async (c) => {
  const dto = await parseJsonBody(c, calcularConversionSchema);

  const result = await withDb(c.env, async (db) => {
    const [prod] = await db
      .select()
      .from(producto)
      .where(eq(producto.id, dto.producto_id))
      .limit(1);

    if (!prod) {
      throw new AppError(
        404,
        `El producto con ID '${dto.producto_id}' no existe.`,
        'PRODUCTO_NOT_FOUND',
      );
    }

    let factor = 1;
    let presentacionNombre = 'Unidad Base Directa';
    const cantPresentacion = dto.cantidad_presentacion ?? 0;
    const unidadesSueltas = dto.unidades_sueltas ?? 0;

    if (dto.presentacion_id) {
      const [pres] = await db
        .select()
        .from(presentacion)
        .where(eq(presentacion.id, dto.presentacion_id))
        .limit(1);

      if (!pres) {
        throw new AppError(
          404,
          `La presentación con ID '${dto.presentacion_id}' no existe.`,
          'PRESENTACION_NOT_FOUND',
        );
      }

      if (pres.productoId !== dto.producto_id) {
        throw new AppError(
          400,
          'La presentación indicada no corresponde al producto especificado.',
          'PRESENTACION_MISMATCH',
        );
      }

      factor = Number(pres.factor);
      presentacionNombre = pres.nombre;
    }

    const unidadesDesdePresentacion = Number((cantPresentacion * factor).toFixed(3));
    const totalUnidadesBase = Number((unidadesDesdePresentacion + unidadesSueltas).toFixed(3));

    return {
      producto_id: prod.id,
      codigo_interno: prod.codigoInterno,
      nombre_producto: prod.nombre,
      unidad_base: prod.unidadBase,
      presentacion: dto.presentacion_id
        ? {
            id: dto.presentacion_id,
            nombre: presentacionNombre,
            factor,
          }
        : null,
      cantidad_presentacion: cantPresentacion,
      unidades_sueltas: unidadesSueltas,
      unidades_desde_presentacion: unidadesDesdePresentacion,
      total_unidades_base: totalUnidadesBase,
    };
  });

  return c.json(result);
});

// ============================================================================
// 4. LISTAS DE PRECIO Y PRECIOS (/listas-precio, /precios/listas, /precios)
// ============================================================================
const listarListasHandler = async (c: Context<AppContext>) => {
  const query = parseQueryParams(c, listarListasPrecioQuerySchema);
  const soloActivos = query.soloActivos !== 'false';
  const cacheKey = `cache:catalogo:listas:${soloActivos ? 'active' : 'all'}`;

  const cached = await getKvJson<ReturnType<typeof formatListaPrecio>[]>(c.env, cacheKey);
  if (cached) {
    c.header('X-Cache', 'HIT');
    return c.json(cached);
  }

  const rows = await withDb(c.env, async (db) => {
    return db
      .select()
      .from(listaPrecio)
      .where(soloActivos ? eq(listaPrecio.activo, true) : undefined)
      .orderBy(asc(listaPrecio.nombre));
  });

  const formatted = rows.map(formatListaPrecio);
  await putKvJson(c.env, cacheKey, formatted, 120);
  c.header('X-Cache', 'MISS');

  return c.json(formatted);
};

catalogoRoutes.get('/listas-precio', listarListasHandler);
catalogoRoutes.get('/precios/listas', listarListasHandler);

const crearListaHandler = async (c: Context<AppContext>) => {
  const actor = c.get('user')!;
  const clientIp = c.get('clientIp') ?? '127.0.0.1';
  const dto = await parseJsonBody(c, crearListaPrecioSchema);
  const codigoNorm = dto.codigo.trim().toUpperCase();

  const created = await withDb(c.env, async (db) => {
    return db.transaction(async (tx) => {
      const [dup] = await tx
        .select({ id: listaPrecio.id })
        .from(listaPrecio)
        .where(eq(listaPrecio.codigo, codigoNorm))
        .limit(1);

      if (dup) {
        throw new AppError(
          409,
          `Ya existe una lista de precio con el código '${codigoNorm}'.`,
          'LISTA_PRECIO_CONFLICT',
        );
      }

      const [inserted] = await tx
        .insert(listaPrecio)
        .values({
          codigo: codigoNorm,
          nombre: dto.nombre.trim(),
          descripcion: dto.descripcion?.trim() || null,
          activo: true,
        })
        .returning();

      await registrarAuditoria(tx, {
        entidad: 'lista_precio',
        registroId: inserted.id,
        accion: 'INSERT',
        usuarioId: actor.id,
        ipOrigen: clientIp,
        valorNuevo: { codigo: inserted.codigo, nombre: inserted.nombre },
      });

      return inserted;
    });
  });

  return c.json(formatListaPrecio(created), 201);
};

catalogoRoutes.post('/listas-precio', preciosAdminRoles, crearListaHandler);
catalogoRoutes.post('/precios/listas', preciosAdminRoles, crearListaHandler);

const actualizarListaHandler = async (c: Context<AppContext>) => {
  const id = parseUuidParam(c.req.param('id'));
  const actor = c.get('user')!;
  const clientIp = c.get('clientIp') ?? '127.0.0.1';
  const dto = await parseJsonBody(c, actualizarListaPrecioSchema);

  const updated = await withDb(c.env, async (db) => {
    return db.transaction(async (tx) => {
      const [actual] = await tx.select().from(listaPrecio).where(eq(listaPrecio.id, id)).limit(1);
      if (!actual) {
        throw new AppError(
          404,
          `Lista de precio con ID '${id}' no encontrada.`,
          'LISTA_PRECIO_NOT_FOUND',
        );
      }

      const nextCodigo = dto.codigo ? dto.codigo.trim().toUpperCase() : actual.codigo;
      if (dto.codigo) {
        const [dup] = await tx
          .select({ id: listaPrecio.id })
          .from(listaPrecio)
          .where(and(eq(listaPrecio.codigo, nextCodigo), ne(listaPrecio.id, id)))
          .limit(1);

        if (dup) {
          throw new AppError(
            409,
            `Ya existe otra lista de precio con el código '${nextCodigo}'.`,
            'LISTA_PRECIO_CONFLICT',
          );
        }
      }

      const [saved] = await tx
        .update(listaPrecio)
        .set({
          codigo: nextCodigo,
          nombre: dto.nombre ? dto.nombre.trim() : actual.nombre,
          descripcion:
            dto.descripcion !== undefined ? dto.descripcion?.trim() || null : actual.descripcion,
          activo: dto.activo !== undefined ? dto.activo : actual.activo,
          actualizadoEn: new Date(),
        })
        .where(eq(listaPrecio.id, id))
        .returning();

      await registrarAuditoria(tx, {
        entidad: 'lista_precio',
        registroId: id,
        accion: 'UPDATE',
        usuarioId: actor.id,
        ipOrigen: clientIp,
        valorAnterior: { codigo: actual.codigo, nombre: actual.nombre, activo: actual.activo },
        valorNuevo: { codigo: saved.codigo, nombre: saved.nombre, activo: saved.activo },
      });

      return saved;
    });
  });

  return c.json(formatListaPrecio(updated));
};

catalogoRoutes.put('/listas-precio/:id', preciosAdminRoles, actualizarListaHandler);
catalogoRoutes.patch('/listas-precio/:id', preciosAdminRoles, actualizarListaHandler);
catalogoRoutes.put('/precios/listas/:id', preciosAdminRoles, actualizarListaHandler);
catalogoRoutes.patch('/precios/listas/:id', preciosAdminRoles, actualizarListaHandler);

const asignarPrecioHandler = async (c: Context<AppContext>) => {
  const actor = c.get('user')!;
  const clientIp = c.get('clientIp') ?? '127.0.0.1';
  const dto = await parseJsonBody(c, asignarPrecioSchema);

  const result = await withDb(c.env, async (db) => {
    return db.transaction(async (tx) => {
      const [lista] = await tx
        .select()
        .from(listaPrecio)
        .where(eq(listaPrecio.id, dto.lista_precio_id))
        .limit(1);

      if (!lista) {
        throw new AppError(
          404,
          `La lista de precio con ID '${dto.lista_precio_id}' no existe.`,
          'LISTA_PRECIO_NOT_FOUND',
        );
      }

      const [prod] = await tx
        .select()
        .from(producto)
        .where(eq(producto.id, dto.producto_id))
        .limit(1);

      if (!prod) {
        throw new AppError(
          404,
          `El producto con ID '${dto.producto_id}' no existe.`,
          'PRODUCTO_NOT_FOUND',
        );
      }

      const [existente] = await tx
        .select()
        .from(precioProducto)
        .where(
          and(
            eq(precioProducto.listaPrecioId, dto.lista_precio_id),
            eq(precioProducto.productoId, dto.producto_id),
          ),
        )
        .limit(1);

      const precioStr = Number(dto.precio).toFixed(4);
      let saved: typeof precioProducto.$inferSelect;

      if (existente) {
        const [updated] = await tx
          .update(precioProducto)
          .set({
            precio: precioStr,
            actualizadoEn: new Date(),
          })
          .where(eq(precioProducto.id, existente.id))
          .returning();
        saved = updated;
      } else {
        const [inserted] = await tx
          .insert(precioProducto)
          .values({
            listaPrecioId: dto.lista_precio_id,
            productoId: dto.producto_id,
            precio: precioStr,
          })
          .returning();
        saved = inserted;
      }

      await registrarAuditoria(tx, {
        entidad: 'precio_producto',
        registroId: saved.id,
        accion: existente ? 'UPDATE' : 'INSERT',
        usuarioId: actor.id,
        ipOrigen: clientIp,
        valorAnterior: existente ? { precio: Number(existente.precio) } : null,
        valorNuevo: {
          lista_precio: lista.codigo,
          producto: prod.codigoInterno,
          precio: Number(saved.precio),
        },
      });

      return {
        id: saved.id,
        lista_precio_id: saved.listaPrecioId,
        lista_codigo: lista.codigo,
        producto_id: saved.productoId,
        producto_codigo: prod.codigoInterno,
        precio: Number(saved.precio),
      };
    });
  });

  return c.json(result);
};

catalogoRoutes.post('/precios', preciosAdminRoles, asignarPrecioHandler);
catalogoRoutes.post('/precios/asignar', preciosAdminRoles, asignarPrecioHandler);

catalogoRoutes.get('/precios/producto/:productoId', async (c) => {
  const productoId = parseUuidParam(c.req.param('productoId'), 'productoId');

  const rows = await withDb(c.env, async (db) => {
    return db
      .select({
        id: precioProducto.id,
        listaPrecioId: precioProducto.listaPrecioId,
        listaCodigo: listaPrecio.codigo,
        listaNombre: listaPrecio.nombre,
        precio: precioProducto.precio,
      })
      .from(precioProducto)
      .innerJoin(listaPrecio, eq(precioProducto.listaPrecioId, listaPrecio.id))
      .where(eq(precioProducto.productoId, productoId))
      .orderBy(asc(listaPrecio.nombre));
  });

  return c.json(
    rows.map((p) => ({
      id: p.id,
      lista_precio_id: p.listaPrecioId,
      lista_codigo: p.listaCodigo,
      lista_nombre: p.listaNombre,
      precio: Number(p.precio),
    })),
  );
});

catalogoRoutes.get('/precios/cliente/:clienteId/producto/:productoId', async (c) => {
  const clienteId = parseUuidParam(c.req.param('clienteId'), 'clienteId');
  const productoId = parseUuidParam(c.req.param('productoId'), 'productoId');

  const result = await withDb(c.env, async (db) => {
    const [cliRow] = await db
      .select({ cli: cliente, lp: listaPrecio })
      .from(cliente)
      .innerJoin(listaPrecio, eq(cliente.listaPrecioId, listaPrecio.id))
      .where(eq(cliente.id, clienteId))
      .limit(1);

    if (!cliRow) {
      throw new AppError(404, `Cliente con ID '${clienteId}' no encontrado.`, 'CLIENTE_NOT_FOUND');
    }

    const [prod] = await db
      .select()
      .from(producto)
      .where(eq(producto.id, productoId))
      .limit(1);

    if (!prod) {
      throw new AppError(
        404,
        `Producto con ID '${productoId}' no encontrado.`,
        'PRODUCTO_NOT_FOUND',
      );
    }

    const [precioRow] = await db
      .select()
      .from(precioProducto)
      .where(
        and(
          eq(precioProducto.listaPrecioId, cliRow.cli.listaPrecioId),
          eq(precioProducto.productoId, productoId),
        ),
      )
      .limit(1);

    if (!precioRow) {
      throw new AppError(
        404,
        `El producto '${prod.nombre}' no tiene precio asignado en la lista '${cliRow.lp.nombre}' del cliente.`,
        'PRECIO_NOT_CONFIGURED',
      );
    }

    return {
      producto_id: prod.id,
      producto_codigo: prod.codigoInterno,
      producto_nombre: prod.nombre,
      unidad_base: prod.unidadBase,
      cliente_id: cliRow.cli.id,
      cliente_nombre: cliRow.cli.razonSocial,
      lista_precio: {
        id: cliRow.lp.id,
        codigo: cliRow.lp.codigo,
        nombre: cliRow.lp.nombre,
      },
      precio_unitario: Number(precioRow.precio),
    };
  });

  return c.json(result);
});
