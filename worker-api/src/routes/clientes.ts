import { Hono } from 'hono';
import { z } from 'zod';
import { and, asc, eq, ilike, ne, or, sql } from 'drizzle-orm';
import { withDb } from '../db/client';
import { cliente, listaPrecio } from '../db/schema';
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

const TIPO_DOCUMENTO = ['DNI', 'RUC', 'CE', 'OTRO'] as const;
export type TipoDocumento = (typeof TIPO_DOCUMENTO)[number];

/**
 * Valida longitud y formato estricto según tipo de documento peruano (RF-073):
 * - DNI: exactamente 8 dígitos numéricos
 * - RUC: exactamente 11 dígitos numéricos
 * - CE: 6 a 12 caracteres alfanuméricos
 * - OTRO: 3 a 20 caracteres
 */
export function validarNumeroDocumento(tipo: TipoDocumento, numero: string): string | null {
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

export const crearClienteSchema = z
  .object({
    tipo_documento: z.enum(TIPO_DOCUMENTO).default('DNI'),
    numero_documento: z.string().trim().min(3).max(20),
    razon_social: z.string().trim().min(2, 'La razón social o nombre es obligatorio.').max(200),
    direccion: z.string().trim().max(250).optional().nullable(),
    telefono: z.string().trim().max(30).optional().nullable(),
    email: z
      .union([z.string().trim().email('Correo electrónico inválido.').max(100), z.literal('')])
      .optional()
      .nullable(),
    lista_precio_id: uuidCustomSchema,
  })
  .superRefine((data, ctx) => {
    const err = validarNumeroDocumento(data.tipo_documento, data.numero_documento);
    if (err) {
      ctx.addIssue({ code: 'custom', path: ['numero_documento'], message: err });
    }
  });

export const actualizarClienteSchema = z
  .object({
    tipo_documento: z.enum(TIPO_DOCUMENTO).optional(),
    numero_documento: z.string().trim().min(3).max(20).optional(),
    razon_social: z.string().trim().min(2).max(200).optional(),
    direccion: z.string().trim().max(250).optional().nullable(),
    telefono: z.string().trim().max(30).optional().nullable(),
    email: z
      .union([z.string().trim().email('Correo electrónico inválido.').max(100), z.literal('')])
      .optional()
      .nullable(),
    lista_precio_id: uuidCustomSchema.optional(),
    activo: z.boolean().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.tipo_documento && data.numero_documento) {
      const err = validarNumeroDocumento(data.tipo_documento, data.numero_documento);
      if (err) {
        ctx.addIssue({ code: 'custom', path: ['numero_documento'], message: err });
      }
    }
  });

const listarClientesQuerySchema = z.object({
  busqueda: z.string().trim().optional(),
  soloActivos: z.enum(['true', 'false']).optional(),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
});

function formatClienteRow(row: {
  cliente: typeof cliente.$inferSelect;
  lista: Pick<typeof listaPrecio.$inferSelect, 'id' | 'codigo' | 'nombre'>;
}) {
  return {
    id: row.cliente.id,
    tipo_documento: row.cliente.tipoDocumento,
    numero_documento: row.cliente.numeroDocumento,
    razon_social: row.cliente.razonSocial,
    direccion: row.cliente.direccion,
    telefono: row.cliente.telefono,
    email: row.cliente.email,
    lista_precio_id: row.cliente.listaPrecioId,
    activo: row.cliente.activo,
    creado_en: row.cliente.creadoEn,
    actualizado_en: row.cliente.actualizadoEn,
    lista_precio: {
      id: row.lista.id,
      codigo: row.lista.codigo,
      nombre: row.lista.nombre,
    },
  };
}

export const clientesRoutes = new Hono<AppContext>();

clientesRoutes.use('*', authMiddleware);

// GET /api/clientes
clientesRoutes.get('/', async (c) => {
  const query = parseQueryParams(c, listarClientesQuerySchema);
  const soloActivos = query.soloActivos === 'true';
  const busqueda = query.busqueda?.trim();

  const result = await withDb(c.env, async (db) => {
    const conditions = [];
    if (soloActivos) {
      conditions.push(eq(cliente.activo, true));
    }
    if (busqueda) {
      const pattern = `%${busqueda}%`;
      conditions.push(
        or(
          ilike(cliente.numeroDocumento, pattern),
          ilike(cliente.razonSocial, pattern),
          ilike(cliente.telefono, pattern),
        ),
      );
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [{ total }] = await db
      .select({ total: sql<number>`count(*)::int` })
      .from(cliente)
      .where(whereClause);

    const baseQuery = db
      .select({
        cliente,
        lista: {
          id: listaPrecio.id,
          codigo: listaPrecio.codigo,
          nombre: listaPrecio.nombre,
        },
      })
      .from(cliente)
      .innerJoin(listaPrecio, eq(cliente.listaPrecioId, listaPrecio.id))
      .where(whereClause)
      .orderBy(asc(cliente.razonSocial));

    const rows =
      query.limit !== undefined
        ? await baseQuery
            .limit(query.limit)
            .offset(((query.page ?? 1) - 1) * query.limit)
        : await baseQuery;

    return { rows: rows.map(formatClienteRow), total };
  });

  c.header('X-Total-Count', String(result.total));
  if (query.page !== undefined) c.header('X-Page', String(query.page));
  if (query.limit !== undefined) c.header('X-Limit', String(query.limit));

  return c.json(result.rows);
});

// GET /api/clientes/:id
clientesRoutes.get('/:id', async (c) => {
  const id = parseUuidParam(c.req.param('id'));

  const found = await withDb(c.env, async (db) => {
    const rows = await db
      .select({
        cliente,
        lista: {
          id: listaPrecio.id,
          codigo: listaPrecio.codigo,
          nombre: listaPrecio.nombre,
        },
      })
      .from(cliente)
      .innerJoin(listaPrecio, eq(cliente.listaPrecioId, listaPrecio.id))
      .where(eq(cliente.id, id))
      .limit(1);

    return rows[0] ? formatClienteRow(rows[0]) : null;
  });

  if (!found) {
    throw new AppError(404, `Cliente con ID '${id}' no encontrado.`, 'CLIENT_NOT_FOUND');
  }

  return c.json(found);
});

// POST /api/clientes
clientesRoutes.post(
  '/',
  requireRoles(
    ROLES.ADMINISTRADOR_PROPIETARIO,
    ROLES.ADMINISTRADOR_SECUNDARIO,
    ROLES.VENDEDOR,
  ),
  async (c) => {
    const dto = await parseJsonBody(c, crearClienteSchema);
    const user = c.get('user')!;
    const ipOrigen = c.get('clientIp');

    const created = await withDb(c.env, async (db) => {
      return db.transaction(async (tx) => {
        const [lista] = await tx
          .select({ id: listaPrecio.id, codigo: listaPrecio.codigo, nombre: listaPrecio.nombre })
          .from(listaPrecio)
          .where(eq(listaPrecio.id, dto.lista_precio_id))
          .limit(1);

        if (!lista) {
          throw new AppError(
            404,
            `La lista de precios con ID '${dto.lista_precio_id}' no existe.`,
            'PRICE_LIST_NOT_FOUND',
          );
        }

        const [duplicado] = await tx
          .select({ id: cliente.id })
          .from(cliente)
          .where(
            and(
              eq(cliente.tipoDocumento, dto.tipo_documento),
              eq(cliente.numeroDocumento, dto.numero_documento),
            ),
          )
          .limit(1);

        if (duplicado) {
          throw new AppError(
            409,
            `Ya existe un cliente con el documento ${dto.tipo_documento} ${dto.numero_documento}.`,
            'DUPLICATE_DOCUMENT',
          );
        }

        const [nuevo] = await tx
          .insert(cliente)
          .values({
            tipoDocumento: dto.tipo_documento,
            numeroDocumento: dto.numero_documento,
            razonSocial: dto.razon_social,
            direccion: dto.direccion || null,
            telefono: dto.telefono || null,
            email: dto.email || null,
            listaPrecioId: dto.lista_precio_id,
          })
          .returning();

        await registrarAuditoria(tx, {
          entidad: 'cliente',
          registroId: nuevo.id,
          accion: 'INSERT',
          usuarioId: user.id,
          ipOrigen,
          valorNuevo: {
            documento: `${nuevo.tipoDocumento} ${nuevo.numeroDocumento}`,
            razon_social: nuevo.razonSocial,
            lista_precio: lista.codigo,
          },
        });

        return formatClienteRow({ cliente: nuevo, lista });
      });
    });

    return c.json(created, 201);
  },
);

// Handler compartido para PUT y PATCH /api/clientes/:id
async function handleActualizarCliente(c: Parameters<typeof parseJsonBody>[0]) {
  const id = parseUuidParam(c.req.param('id'));
  const dto = await parseJsonBody(c, actualizarClienteSchema);
  const user = c.get('user')!;
  const ipOrigen = c.get('clientIp');

  const updated = await withDb(c.env, async (db) => {
    return db.transaction(async (tx) => {
      const [actualRow] = await tx
        .select({
          cliente,
          lista: {
            id: listaPrecio.id,
            codigo: listaPrecio.codigo,
            nombre: listaPrecio.nombre,
          },
        })
        .from(cliente)
        .innerJoin(listaPrecio, eq(cliente.listaPrecioId, listaPrecio.id))
        .where(eq(cliente.id, id))
        .limit(1);

      if (!actualRow) {
        throw new AppError(404, `Cliente con ID '${id}' no encontrado.`, 'CLIENT_NOT_FOUND');
      }

      const tipoDocFinal = (dto.tipo_documento ?? actualRow.cliente.tipoDocumento) as TipoDocumento;
      const numDocFinal = dto.numero_documento ?? actualRow.cliente.numeroDocumento;

      if (dto.tipo_documento !== undefined || dto.numero_documento !== undefined) {
        const docError = validarNumeroDocumento(tipoDocFinal, numDocFinal);
        if (docError) {
          throw new AppError(400, docError, 'VALIDATION_ERROR');
        }

        const [duplicado] = await tx
          .select({ id: cliente.id })
          .from(cliente)
          .where(
            and(
              eq(cliente.tipoDocumento, tipoDocFinal),
              eq(cliente.numeroDocumento, numDocFinal),
              ne(cliente.id, id),
            ),
          )
          .limit(1);

        if (duplicado) {
          throw new AppError(
            409,
            `Ya existe otro cliente con el documento ${tipoDocFinal} ${numDocFinal}.`,
            'DUPLICATE_DOCUMENT',
          );
        }
      }

      let listaFinal = actualRow.lista;
      if (dto.lista_precio_id && dto.lista_precio_id !== actualRow.cliente.listaPrecioId) {
        const [nuevaLista] = await tx
          .select({ id: listaPrecio.id, codigo: listaPrecio.codigo, nombre: listaPrecio.nombre })
          .from(listaPrecio)
          .where(eq(listaPrecio.id, dto.lista_precio_id))
          .limit(1);

        if (!nuevaLista) {
          throw new AppError(
            404,
            `La lista de precios con ID '${dto.lista_precio_id}' no existe.`,
            'PRICE_LIST_NOT_FOUND',
          );
        }
        listaFinal = nuevaLista;
      }

      const [actualizado] = await tx
        .update(cliente)
        .set({
          tipoDocumento: tipoDocFinal,
          numeroDocumento: numDocFinal,
          razonSocial: dto.razon_social ?? actualRow.cliente.razonSocial,
          direccion: dto.direccion !== undefined ? dto.direccion || null : actualRow.cliente.direccion,
          telefono: dto.telefono !== undefined ? dto.telefono || null : actualRow.cliente.telefono,
          email: dto.email !== undefined ? dto.email || null : actualRow.cliente.email,
          listaPrecioId: listaFinal.id,
          activo: dto.activo !== undefined ? dto.activo : actualRow.cliente.activo,
        })
        .where(eq(cliente.id, id))
        .returning();

      await registrarAuditoria(tx, {
        entidad: 'cliente',
        registroId: id,
        accion: 'UPDATE',
        usuarioId: user.id,
        ipOrigen,
        valorAnterior: {
          documento: `${actualRow.cliente.tipoDocumento} ${actualRow.cliente.numeroDocumento}`,
          razon_social: actualRow.cliente.razonSocial,
          lista_precio: actualRow.lista.codigo,
          activo: actualRow.cliente.activo,
        },
        valorNuevo: {
          documento: `${actualizado.tipoDocumento} ${actualizado.numeroDocumento}`,
          razon_social: actualizado.razonSocial,
          lista_precio: listaFinal.codigo,
          activo: actualizado.activo,
        },
      });

      return formatClienteRow({ cliente: actualizado, lista: listaFinal });
    });
  });

  return c.json(updated);
}

clientesRoutes.put(
  '/:id',
  requireRoles(ROLES.ADMINISTRADOR_PROPIETARIO, ROLES.ADMINISTRADOR_SECUNDARIO),
  handleActualizarCliente,
);

clientesRoutes.patch(
  '/:id',
  requireRoles(ROLES.ADMINISTRADOR_PROPIETARIO, ROLES.ADMINISTRADOR_SECUNDARIO),
  handleActualizarCliente,
);
