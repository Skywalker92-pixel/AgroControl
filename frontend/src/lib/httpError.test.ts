import { describe, it, expect } from 'vitest';
import axios from 'axios';
import { isRequestCanceled, normalizeHttpError } from './httpError';

describe('httpError — Normalización centralizada de errores HTTP', () => {
  it('detecta cancelaciones de AbortController / Axios Cancel', () => {
    const cancelErr = new axios.CanceledError('aborted');
    expect(isRequestCanceled(cancelErr)).toBe(true);
    const normalized = normalizeHttpError(cancelErr);
    expect(normalized.isCanceled).toBe(true);
    expect(normalized.kind).toBe('canceled');
  });

  it('devuelve mensaje de verificación pendiente ante pérdida de red en escritura', () => {
    const netErr = { code: 'ERR_NETWORK', message: 'Network Error' };
    const normalized = normalizeHttpError(netErr, { isWriteOperation: true });
    expect(normalized.isUncertainWrite).toBe(true);
    expect(normalized.message).toBe(
      'No pudimos confirmar el movimiento. Verifica el historial antes de volver a intentarlo.',
    );
  });

  it('devuelve mensaje claro en error de red para lecturas sin simular éxito', () => {
    const netErr = { code: 'ERR_NETWORK', message: 'Network Error' };
    const normalized = normalizeHttpError(netErr, { isWriteOperation: false });
    expect(normalized.isUncertainWrite).toBe(false);
    expect(normalized.message).toBe(
      'No pudimos conectarnos con el servidor. Comprueba tu conexión.',
    );
  });

  it('traduce 401 y 403 con mensajes comprensibles', () => {
    expect(normalizeHttpError({ response: { status: 401, data: {} } }).message).toBe(
      'Tu sesión ha finalizado. Vuelve a ingresar.',
    );
    expect(normalizeHttpError({ response: { status: 403, data: {} } }).message).toBe(
      'No tienes permiso para realizar esta acción.',
    );
  });

  it('clasifica stock insuficiente y oculta trazas SQL internas en errores 500/400', () => {
    const stockErr = normalizeHttpError({
      response: {
        status: 409,
        data: {
          code: 'INSUFFICIENT_STOCK',
          message: 'Solicitaste retirar 30 unidades y solamente hay 20 disponibles.',
        },
      },
    });
    expect(stockErr.kind).toBe('insufficient_stock');
    expect(stockErr.message).toContain('Solicitaste retirar 30');

    const sqlLeakErr = normalizeHttpError({
      response: {
        status: 500,
        data: {
          message: 'SELECT * FROM stock_saldo failed at drizzle/pg_pool',
        },
      },
    });
    expect(sqlLeakErr.message).not.toContain('SELECT');
    expect(sqlLeakErr.message).not.toContain('drizzle');
  });
});
