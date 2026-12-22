import { z } from 'zod';
import type { Context } from 'hono';
import { AppError } from './error-handler';

const UUID_HEX_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Valida formato UUID hexadecimal estándar de PostgreSQL (8-4-4-4-12),
 * compatible tanto con UUIDs v4 generados por gen_random_uuid() como con los UUIDs del seed.
 */
export const uuidCustomSchema = z
  .string()
  .trim()
  .regex(UUID_HEX_REGEX, 'Identificador UUID inválido.');

export const pgUuidSchema = uuidCustomSchema;

export function parseUuidParam(value: string | undefined, paramName = 'id'): string {
  const result = uuidCustomSchema.safeParse(value);
  if (!result.success) {
    throw new AppError(400, `El parámetro '${paramName}' debe ser un UUID válido.`, 'INVALID_UUID');
  }
  return result.data;
}

export async function parseJsonBody<T extends z.ZodType>(
  c: Context,
  schema: T,
): Promise<z.infer<T>> {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    throw new AppError(400, 'El cuerpo de la solicitud no es un JSON válido.', 'INVALID_JSON');
  }

  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => ({
      campo: i.path.join('.'),
      mensaje: i.message,
    }));
    throw new AppError(400, 'Datos de entrada inválidos.', 'VALIDATION_ERROR', issues);
  }
  return parsed.data;
}

export function parseQueryParams<T extends z.ZodType>(
  c: Context,
  schema: T,
): z.infer<T> {
  const query = c.req.query();
  const parsed = schema.safeParse(query);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => ({
      campo: i.path.join('.'),
      mensaje: i.message,
    }));
    throw new AppError(400, 'Parámetros de consulta inválidos.', 'VALIDATION_ERROR', issues);
  }
  return parsed.data;
}
