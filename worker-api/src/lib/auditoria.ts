import type { DbClient, DbTransaction } from '../db/client';
import { auditoria } from '../db/schema';

export type AccionAuditoria =
  | 'INSERT'
  | 'UPDATE'
  | 'DELETE'
  | 'ANULACION'
  | 'AJUSTE'
  | 'MERMA_BAJA'
  | 'LOGIN'
  | 'LOGOUT'
  | 'CAMBIO_PASSWORD'
  | 'RESET_PASSWORD'
  | 'RESOLUCION';

export interface RegistroAuditoriaInput {
  entidad: string;
  registroId: string;
  accion: AccionAuditoria;
  valorAnterior?: Record<string, unknown> | null;
  valorNuevo?: Record<string, unknown> | null;
  usuarioId?: string | null;
  dispositivoId?: string | null;
  ipOrigen?: string | null;
}

/**
 * Helper transaccional de auditoría (RNF-062, RNF-063).
 * Acepta `tx` dentro de `db.transaction(...)` para garantizar que si la operación
 * falla y hace rollback, no queden registros de auditoría fantasma.
 */
export async function registrarAuditoria(
  executor: DbClient | DbTransaction,
  input: RegistroAuditoriaInput,
): Promise<void> {
  await executor.insert(auditoria).values({
    entidad: input.entidad,
    registroId: input.registroId,
    accion: input.accion,
    valorAnterior: input.valorAnterior ?? null,
    valorNuevo: input.valorNuevo ?? null,
    usuarioId: input.usuarioId ?? null,
    dispositivoId: input.dispositivoId ?? null,
    ipOrigen: input.ipOrigen ?? null,
  });
}
