import { Hono } from 'hono';
import { z } from 'zod';
import { desc, eq, inArray, sql } from 'drizzle-orm';
import { withDb } from '../db/client';
import {
  abonoCredito,
  cliente,
  operacionSincronizada,
  usuario,
} from '../db/schema';
import { registrarAuditoria } from '../lib/auditoria';
import { authMiddleware, requireRoles } from '../middleware/auth';
import { AppError } from '../middleware/error-handler';
import {
  parseJsonBody,
  parseQueryParams,
  parseUuidParam,
  uuidCustomSchema,
} from '../middleware/validate';
import { ROLES, type AppContext } from '../types/env';

const listarCreditosQuerySchema = z.object({
  cliente_id: uuidCustomSchema.optional(),
  estado: z.enum(['PENDIENTE', 'PARCIAL', 'PAGADO', 'TODOS']).optional().default('TODOS'),
  busqueda: z.string().trim().optional(),
});

const registrarAbonoSchema = z.object({
  monto: z.coerce
    .number({ error: 'El monto del abono debe ser numérico.' })
    .gt(0, 'El monto del abono debe ser mayor a cero.'),
  metodo_pago: z
    .enum(['EFECTIVO', 'YAPE', 'PLIN', 'TRANSFERENCIA'])
    .optional()
    .default('EFECTIVO'),
  referencia: z.string().trim().max(100).optional().nullable(),
  observaciones: z.string().trim().max(300).optional().nullable(),
});

export const creditosRoutes = new Hono<AppContext>();

creditosRoutes.use(
  '*',
  authMiddleware,
  requireRoles(
    ROLES.ADMINISTRADOR_PROPIETARIO,
    ROLES.ADMINISTRADOR_SECUNDARIO,
    ROLES.OPERADOR_ALMACEN,
  ),
);

// GET /api/creditos — Lista todas las ventas a crédito (PENDIENTE) y sus abonos (RF-087)
creditosRoutes.get('/', async (c) => {
  const query = parseQueryParams(c, listarCreditosQuerySchema);

  const data = await withDb(c.env, async (db) => {
    const ops = await db
      .select({
        id: operacionSincronizada.id,
        usuarioId: operacionSincronizada.usuarioId,
        vendedorNombre: usuario.nombreCompleto,
        cargaDistribucionId: operacionSincronizada.cargaDistribucionId,
        estadoSync: operacionSincronizada.estadoSync,
        datosOperacion: operacionSincronizada.datosOperacion,
        fechaOperacion: operacionSincronizada.fechaOperacion,
      })
      .from(operacionSincronizada)
      .leftJoin(usuario, eq(operacionSincronizada.usuarioId, usuario.id))
      .where(
        sql`${operacionSincronizada.tipoOperacion} = 'VENTA'
          AND ${operacionSincronizada.estadoSync} IN ('APLICADA', 'RESUELTA_APROBADA')
          AND (${operacionSincronizada.datosOperacion}->>'metodo_pago' = 'PENDIENTE'
            OR COALESCE((${operacionSincronizada.datosOperacion}->>'total')::numeric, 0) > COALESCE((${operacionSincronizada.datosOperacion}->>'monto_cobrado')::numeric, 0))`,
      )
      .orderBy(desc(operacionSincronizada.fechaOperacion));

    const opIds = ops.map((o) => o.id);
    const abonosRows =
      opIds.length > 0
        ? await db
            .select({
              id: abonoCredito.id,
              operacionId: abonoCredito.operacionId,
              monto: abonoCredito.monto,
              metodoPago: abonoCredito.metodoPago,
              referencia: abonoCredito.referencia,
              observaciones: abonoCredito.observaciones,
              fechaPago: abonoCredito.fechaPago,
              registradoPorNombre: usuario.nombreCompleto,
            })
            .from(abonoCredito)
            .leftJoin(usuario, eq(abonoCredito.registradoPor, usuario.id))
            .where(inArray(abonoCredito.operacionId, opIds))
            .orderBy(desc(abonoCredito.fechaPago))
        : [];

    const clienteIds = Array.from(
      new Set(
        ops
          .map((o) => (o.datosOperacion as Record<string, unknown>)?.cliente_id)
          .filter((v): v is string => typeof v === 'string' && v.length > 0),
      ),
    );

    const clientesRows =
      clienteIds.length > 0
        ? await db
            .select({
              id: cliente.id,
              razonSocial: cliente.razonSocial,
              numeroDocumento: cliente.numeroDocumento,
              telefono: cliente.telefono,
            })
            .from(cliente)
            .where(inArray(cliente.id, clienteIds))
        : [];

    const clientesMap = new Map(clientesRows.map((cl) => [cl.id, cl]));
    const abonosByOp = new Map<string, typeof abonosRows>();
    for (const ab of abonosRows) {
      const list = abonosByOp.get(ab.operacionId) ?? [];
      list.push(ab);
      abonosByOp.set(ab.operacionId, list);
    }

    const items = ops
      .map((op) => {
        const datos = (op.datosOperacion ?? {}) as Record<string, unknown>;
        const clienteId = typeof datos.cliente_id === 'string' ? datos.cliente_id : null;
        const cli = clienteId ? clientesMap.get(clienteId) : null;
        const total = Number(Number(datos.total ?? 0).toFixed(2));
        const cobradoInicial = Number(Number(datos.monto_cobrado ?? 0).toFixed(2));
        const abonosOp = abonosByOp.get(op.id) ?? [];
        const totalAbonado = Number(
          abonosOp.reduce((acc, a) => acc + Number(a.monto), 0).toFixed(2),
        );
        const totalPagado = Number((cobradoInicial + totalAbonado).toFixed(2));
        const saldoPendiente = Number(Math.max(0, total - totalPagado).toFixed(2));
        const estadoCredito: 'PENDIENTE' | 'PARCIAL' | 'PAGADO' =
          saldoPendiente <= 0.009
            ? 'PAGADO'
            : totalPagado > 0
              ? 'PARCIAL'
              : 'PENDIENTE';

        return {
          operacion_id: op.id,
          fecha_operacion: op.fechaOperacion,
          cliente_id: clienteId,
          cliente_nombre:
            cli?.razonSocial ||
            (typeof datos.cliente_nombre === 'string' ? datos.cliente_nombre : 'Cliente en Ruta'),
          cliente_documento: cli?.numeroDocumento ?? null,
          cliente_telefono: cli?.telefono ?? null,
          vendedor_nombre: op.vendedorNombre ?? 'Vendedor',
          total,
          cobrado_inicial: cobradoInicial,
          total_abonado: totalAbonado,
          saldo_pendiente: saldoPendiente,
          estado_credito: estadoCredito,
          observaciones: typeof datos.observaciones === 'string' ? datos.observaciones : null,
          abonos: abonosOp.map((a) => ({
            id: a.id,
            monto: Number(a.monto),
            metodo_pago: a.metodoPago,
            referencia: a.referencia,
            observaciones: a.observaciones,
            fecha_pago: a.fechaPago,
            registrado_por: a.registradoPorNombre ?? 'Admin',
          })),
        };
      })
      .filter((item) => {
        if (query.cliente_id && item.cliente_id !== query.cliente_id) return false;
        if (query.estado !== 'TODOS' && item.estado_credito !== query.estado) return false;
        if (query.busqueda) {
          const q = query.busqueda.toLowerCase();
          const matchNombre = item.cliente_nombre.toLowerCase().includes(q);
          const matchDoc = (item.cliente_documento ?? '').toLowerCase().includes(q);
          const matchVend = item.vendedor_nombre.toLowerCase().includes(q);
          if (!matchNombre && !matchDoc && !matchVend) return false;
        }
        return true;
      });

    const resumen = {
      total_creditos: items.length,
      monto_total_fiado: Number(items.reduce((acc, i) => acc + i.total, 0).toFixed(2)),
      total_recuperado: Number(
        items.reduce((acc, i) => acc + i.cobrado_inicial + i.total_abonado, 0).toFixed(2),
      ),
      saldo_por_cobrar: Number(
        items.reduce((acc, i) => acc + i.saldo_pendiente, 0).toFixed(2),
      ),
    };

    return { resumen, items };
  });

  return c.json(data);
});

// POST /api/creditos/:operacionId/abonos — Registra un abono parcial o pago total (RF-087)
creditosRoutes.post('/:operacionId/abonos', async (c) => {
  const operacionId = parseUuidParam(c.req.param('operacionId'), 'operacionId');
  const dto = await parseJsonBody(c, registrarAbonoSchema);
  const actor = c.get('user')!;
  const clientIp = c.get('clientIp') ?? '127.0.0.1';

  const result = await withDb(c.env, async (db) => {
    return db.transaction(async (tx) => {
      const [op] = await tx
        .select()
        .from(operacionSincronizada)
        .where(eq(operacionSincronizada.id, operacionId))
        .limit(1);

      if (!op || op.tipoOperacion !== 'VENTA') {
        throw new AppError(404, 'Venta a crédito no encontrada.', 'CREDIT_NOT_FOUND');
      }

      const datos = (op.datosOperacion ?? {}) as Record<string, unknown>;
      const total = Number(Number(datos.total ?? 0).toFixed(2));
      const cobradoInicial = Number(Number(datos.monto_cobrado ?? 0).toFixed(2));
      const clienteId = typeof datos.cliente_id === 'string' ? datos.cliente_id : null;

      const [agg] = await tx
        .select({
          suma: sql<string>`COALESCE(SUM(${abonoCredito.monto}), 0)`,
        })
        .from(abonoCredito)
        .where(eq(abonoCredito.operacionId, operacionId));

      const abonadoPrevio = Number(Number(agg?.suma ?? 0).toFixed(2));
      const saldoActual = Number(Math.max(0, total - cobradoInicial - abonadoPrevio).toFixed(2));

      if (saldoActual <= 0.009) {
        throw new AppError(400, 'Esta cuenta a crédito ya se encuentra completamente pagada.', 'ALREADY_PAID');
      }

      if (dto.monto > saldoActual + 0.009) {
        throw new AppError(
          400,
          `El abono (S/ ${dto.monto.toFixed(2)}) supera el saldo pendiente (S/ ${saldoActual.toFixed(2)}).`,
          'AMOUNT_EXCEEDS_BALANCE',
        );
      }

      const [creado] = await tx
        .insert(abonoCredito)
        .values({
          operacionId,
          clienteId,
          monto: dto.monto.toFixed(2),
          metodoPago: dto.metodo_pago,
          referencia: dto.referencia?.trim() || null,
          observaciones: dto.observaciones?.trim() || null,
          registradoPor: actor.id,
        })
        .returning();

      const nuevoSaldo = Number(Math.max(0, saldoActual - dto.monto).toFixed(2));

      await registrarAuditoria(tx, {
        entidad: 'abono_credito',
        registroId: creado.id,
        accion: 'INSERT',
        usuarioId: actor.id,
        ipOrigen: clientIp,
        valorAnterior: { saldo_pendiente: saldoActual },
        valorNuevo: {
          operacion_id: operacionId,
          monto: dto.monto,
          metodo_pago: dto.metodo_pago,
          saldo_pendiente: nuevoSaldo,
        },
      });

      return {
        mensaje:
          nuevoSaldo <= 0.009
            ? 'Pago total registrado. Cuenta saldada.'
            : `Abono registrado. Saldo pendiente: S/ ${nuevoSaldo.toFixed(2)}`,
        abono_id: creado.id,
        saldo_pendiente: nuevoSaldo,
        estado_credito: nuevoSaldo <= 0.009 ? 'PAGADO' : 'PARCIAL',
      };
    });
  });

  return c.json(result, 201);
});
