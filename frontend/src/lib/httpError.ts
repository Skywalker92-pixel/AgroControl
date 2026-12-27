import axios from 'axios';

export type HttpErrorKind =
  | 'canceled'
  | 'validation'
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'conflict'
  | 'insufficient_stock'
  | 'timeout'
  | 'network'
  | 'server'
  | 'unknown';

export interface NormalizedHttpError {
  kind: HttpErrorKind;
  status?: number;
  code?: string;
  message: string;
  isCanceled: boolean;
  isUncertainWrite: boolean;
}

const UNSAFE_INTERNAL_PATTERN =
  /(SELECT\s+|INSERT\s+INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM|stack:|at\s+\w+\s*\(|postgres|drizzle|pg_)/i;

function sanitizeServerMessage(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (UNSAFE_INTERNAL_PATTERN.test(trimmed)) return null;
  return trimmed;
}

export function isRequestCanceled(err: unknown): boolean {
  if (axios.isCancel(err)) return true;
  if (err && typeof err === 'object') {
    const record = err as { code?: string; name?: string };
    return record.code === 'ERR_CANCELED' || record.name === 'CanceledError' || record.name === 'AbortError';
  }
  return false;
}

export function normalizeHttpError(
  err: unknown,
  options: { isWriteOperation?: boolean; fallbackMessage?: string } = {},
): NormalizedHttpError {
  const { isWriteOperation = false, fallbackMessage } = options;

  if (isRequestCanceled(err)) {
    return {
      kind: 'canceled',
      message: 'Consulta cancelada por cambio de selección.',
      isCanceled: true,
      isUncertainWrite: false,
    };
  }

  const axiosErr = err as {
    code?: string;
    message?: string;
    response?: {
      status?: number;
      data?: { message?: unknown; code?: unknown };
    };
  };

  if (!axiosErr?.response) {
    const isTimeout =
      axiosErr?.code === 'ECONNABORTED' ||
      (typeof axiosErr?.message === 'string' && axiosErr.message.toLowerCase().includes('timeout'));

    if (isWriteOperation) {
      return {
        kind: isTimeout ? 'timeout' : 'network',
        message:
          'No pudimos confirmar el movimiento. Verifica el historial antes de volver a intentarlo.',
        isCanceled: false,
        isUncertainWrite: true,
      };
    }

    return {
      kind: isTimeout ? 'timeout' : 'network',
      message: isTimeout
        ? 'La consulta tardó más de lo esperado. Intenta nuevamente.'
        : 'No pudimos conectarnos con el servidor. Comprueba tu conexión.',
      isCanceled: false,
      isUncertainWrite: false,
    };
  }

  const status = axiosErr.response.status;
  const code =
    typeof axiosErr.response.data?.code === 'string' ? axiosErr.response.data.code : undefined;
  const serverMsg = sanitizeServerMessage(axiosErr.response.data?.message);

  if (status === 401) {
    return {
      kind: 'unauthorized',
      status,
      code,
      message: 'Tu sesión ha finalizado. Vuelve a ingresar.',
      isCanceled: false,
      isUncertainWrite: false,
    };
  }

  if (status === 403) {
    return {
      kind: 'forbidden',
      status,
      code,
      message: serverMsg || 'No tienes permiso para realizar esta acción.',
      isCanceled: false,
      isUncertainWrite: false,
    };
  }

  if (status === 404) {
    return {
      kind: 'not_found',
      status,
      code,
      message: serverMsg || 'No se encontró el registro solicitado.',
      isCanceled: false,
      isUncertainWrite: false,
    };
  }

  if (status === 409 || code === 'INSUFFICIENT_STOCK' || (serverMsg && /insuficiente/i.test(serverMsg))) {
    const isStock = code === 'INSUFFICIENT_STOCK' || Boolean(serverMsg && /insuficiente/i.test(serverMsg));
    return {
      kind: isStock ? 'insufficient_stock' : 'conflict',
      status,
      code,
      message: serverMsg || 'La operación entra en conflicto con el estado actual del registro.',
      isCanceled: false,
      isUncertainWrite: false,
    };
  }

  if (status === 400 || status === 422) {
    return {
      kind: 'validation',
      status,
      code,
      message: serverMsg || 'Revisa los datos ingresados antes de continuar.',
      isCanceled: false,
      isUncertainWrite: false,
    };
  }

  if (status && status >= 500) {
    return {
      kind: 'server',
      status,
      code,
      message: isWriteOperation
        ? 'Ocurrió un error interno en el servidor. Verifica el historial antes de volver a intentarlo.'
        : fallbackMessage || 'El servidor no pudo completar la solicitud. Intenta nuevamente.',
      isCanceled: false,
      isUncertainWrite: isWriteOperation,
    };
  }

  return {
    kind: 'unknown',
    status,
    code,
    message: serverMsg || fallbackMessage || 'Ocurrió un error inesperado.',
    isCanceled: false,
    isUncertainWrite: false,
  };
}
