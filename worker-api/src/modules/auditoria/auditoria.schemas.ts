import { z } from 'zod';
import type { AccionAuditoria } from '../../lib/auditoria';
import { pgUuidSchema } from '../../middleware/validate';

export const ACCIONES_AUDITORIA = [
  'INSERT',
  'UPDATE',
  'DELETE',
  'ANULACION',
  'AJUSTE',
  'LOGIN',
  'LOGOUT',
  'CAMBIO_PASSWORD',
  'RESET_PASSWORD',
  'RESOLUCION',
] as const satisfies readonly AccionAuditoria[];

const optionalIsoDateSchema = z
  .string()
  .trim()
  .refine((val) => !Number.isNaN(Date.parse(val)), {
    message: 'Formato de fecha inválido (use ISO 8601).',
  })
  .optional();

export const consultarAuditoriaQuerySchema = z.object({
  entidad: z.string().trim().min(1).max(50).optional(),
  accion: z.enum(ACCIONES_AUDITORIA, { error: 'Acción de auditoría inválida.' }).optional(),
  usuario_id: pgUuidSchema('usuario_id debe ser un UUID válido.').optional(),
  registro_id: pgUuidSchema('registro_id debe ser un UUID válido.').optional(),
  desde: optionalIsoDateSchema,
  hasta: optionalIsoDateSchema,
  page: z.coerce
    .number({ error: 'page debe ser numérico.' })
    .int()
    .min(1, 'page debe ser mayor o igual a 1.')
    .default(1),
  limit: z.coerce
    .number({ error: 'limit debe ser numérico.' })
    .int()
    .min(1, 'limit debe ser al menos 1.')
    .max(200, 'limit no puede exceder 200 registros.')
    .default(50),
});

export type ConsultarAuditoriaQuery = z.infer<typeof consultarAuditoriaQuerySchema>;
