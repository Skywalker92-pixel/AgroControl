import type { ErrorHandler } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import type { AppContext } from '../types/env';

export class AppError extends Error {
  public readonly statusCode: ContentfulStatusCode;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(
    statusCode: ContentfulStatusCode,
    message: string,
    code = 'APP_ERROR',
    details?: unknown,
  ) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

/**
 * Manejador global de errores (RNF-012):
 * Nunca expone stack traces, credenciales ni detalles internos de PostgreSQL al cliente.
 */
export const errorHandler: ErrorHandler<AppContext> = (err, c) => {
  const requestId = c.get('requestId') ?? 'unknown';

  if (err instanceof AppError) {
    return c.json(
      {
        statusCode: err.statusCode,
        code: err.code,
        message: err.message,
        ...(err.details !== undefined ? { details: err.details } : {}),
        requestId,
      },
      err.statusCode,
    );
  }

  console.error(
    JSON.stringify({
      level: 'error',
      timestamp: new Date().toISOString(),
      requestId,
      path: c.req.path,
      errorName: err.name,
      errorMessage: err.message,
    }),
  );

  return c.json(
    {
      statusCode: 500,
      code: 'INTERNAL_SERVER_ERROR',
      message: 'Ocurrió un error interno procesando la solicitud.',
      requestId,
    },
    500,
  );
};
