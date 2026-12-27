import { describe, it, expect, beforeEach } from 'vitest';
import { useWarehouseStore } from '../store/warehouseStore';

function calcularTotalBase(cantidadPresentacion: number, factor: number, sueltas: number) {
  return Number((cantidadPresentacion * factor + sueltas).toFixed(3));
}

function formatoMonedaPeruana(valor: number) {
  return `S/ ${Number(valor).toFixed(2)}`;
}

describe('Conversión de unidades, moneda peruana y store de almacén', () => {
  beforeEach(() => {
    const storage = new Map<string, string>();
    Object.defineProperty(globalThis, 'localStorage', {
      value: {
        getItem: (k: string) => storage.get(k) ?? null,
        setItem: (k: string, v: string) => {
          storage.set(k, v);
        },
        removeItem: (k: string) => {
          storage.delete(k);
        },
      },
      configurable: true,
    });
  });

  it('convierte cajas + unidades sueltas manteniendo precisión de 3 decimales', () => {
    expect(calcularTotalBase(2, 12, 5)).toBe(29);
    expect(calcularTotalBase(1, 2.5, 0.25)).toBe(2.75);
  });

  it('formatea importes en soles peruanos con 2 decimales', () => {
    expect(formatoMonedaPeruana(95)).toBe('S/ 95.00');
    expect(formatoMonedaPeruana(18.5)).toBe('S/ 18.50');
  });

  it('sincroniza almacenActivo con la respuesta fresca del servidor eliminando mojibake cacheado', () => {
    useWarehouseStore.setState({
      almacenActivo: {
        id: 'a0000000-0000-0000-0000-000000000001',
        codigo: 'ALM-CENTRAL',
        nombre: 'AlmacÃ©n Central (Local Comercial)',
        tipo: 'ALMACEN',
        activo: true,
      },
      almacenes: [],
    });

    useWarehouseStore.getState().setAlmacenes([
      {
        id: 'a0000000-0000-0000-0000-000000000001',
        codigo: 'ALM-CENTRAL',
        nombre: 'Almacén Central (Local Comercial)',
        tipo: 'ALMACEN',
        activo: true,
      },
    ]);

    expect(useWarehouseStore.getState().almacenActivo?.nombre).toBe(
      'Almacén Central (Local Comercial)',
    );
  });
});
