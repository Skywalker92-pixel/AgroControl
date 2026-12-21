import { z } from 'zod';
import type { Context } from 'hono';
import { AppError } from './error-handler';

export const PG_UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function pgUuidSchema(message = 'Identificador UUID inválido.') {
  return z.string().trim().regex(PG_UUID_REGEX, message);
}

const uuidSchema = pgUuidSchema();

export function parseUuidParam(value: string | undefined, paramName = 'id'): string {
  const result = uuidSchema.safeParse(value);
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
