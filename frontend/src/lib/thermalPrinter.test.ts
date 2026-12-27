import { describe, expect, it } from 'vitest';
import {
  buildTestPageText,
  buildTicketVentaText,
  DEFAULT_PRINTER_CONFIG,
  encodeEscPosBase64,
  getColumnsForPaper,
  sanitizeEscPosText,
} from './thermalPrinter';

describe('Thermal Printer ESC/POS (80mm y 58mm)', () => {
  it('usa 80mm (48 columnas) por defecto y soporta 58mm (32 columnas)', () => {
    expect(DEFAULT_PRINTER_CONFIG.paperWidthMm).toBe(80);
    expect(getColumnsForPaper(80)).toBe(48);
    expect(getColumnsForPaper(58)).toBe(32);
  });

  it('respeta el ancho máximo de línea en tickets de 80mm y 58mm', () => {
    const sample = {
      codigoOperacion: 'op-1234567890',
      fechaIso: '2026-12-25T15:30:00.000Z',
      clienteNombre: 'Agrícola Valle Verde S.A.C.',
      clienteDocumento: '20601122334',
      metodoPago: 'EFECTIVO',
      items: [
        {
          nombre: 'Urea Granulada 50kg FertiPerú',
          cantidadTexto: '2 sacos',
          precioUnitario: 115,
          subtotal: 230,
        },
      ],
      total: 230,
      montoCobrado: 250,
      vuelto: 20,
    };

    const ticket80 = buildTicketVentaText(sample, 80);
    const ticket58 = buildTicketVentaText(sample, 58);

    expect(ticket80).toContain('TOTAL A PAGAR:');
    expect(ticket80).toContain('S/ 230.00');
    expect(ticket80).toContain('AgroControl Pro');
    expect(ticket80).toContain('Sistema desarrollado por Automatrix');
    expect(ticket58).toContain('AgroControl Pro');
    expect(ticket58).toContain('Automatrix');

    for (const line of ticket58.split('\n')) {
      expect(line.length).toBeLessThanOrEqual(32);
    }
    for (const line of ticket80.split('\n')) {
      expect(line.length).toBeLessThanOrEqual(48);
    }
  });

  it('sanitiza tildes y genera comandos binarios ESC/POS con corte automático', () => {
    expect(sanitizeEscPosText('Almacén Cañete Perú')).toBe('Almacen Canete Peru');

    const b64 = encodeEscPosBase64(buildTestPageText(80), true);
    const decoded = atob(b64);

    // Inicia con ESC @ (0x1B 0x40)
    expect(decoded.charCodeAt(0)).toBe(0x1b);
    expect(decoded.charCodeAt(1)).toBe(0x40);
    // Termina con GS V 66 0 (0x1D 0x56 0x42 0x00)
    expect(decoded.charCodeAt(decoded.length - 4)).toBe(0x1d);
    expect(decoded.charCodeAt(decoded.length - 3)).toBe(0x56);
    expect(decoded.charCodeAt(decoded.length - 2)).toBe(0x42);
    expect(decoded.charCodeAt(decoded.length - 1)).toBe(0x00);
  });
});
