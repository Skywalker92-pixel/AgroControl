import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { CargaActivaMovil, Cliente, OperacionSyncLocal } from '../types';

const mockSyncApi = vi.hoisted(() => ({
  push: vi.fn(),
  pull: vi.fn(),
  registrarDispositivo: vi.fn(),
}));

const mockMobileDb = vi.hoisted(() => ({
  cargarEstadoOfflineCompleto: vi.fn(),
  guardarVentaAtomicaIndexedDB: vi.fn(),
  guardarPullIndexedDB: vi.fn(),
  actualizarColaIndexedDB: vi.fn(),
  remapearClientesYColaIndexedDB: vi.fn(),
  limpiarSincronizadasIndexedDB: vi.fn(),
  limpiarCargaActivaIndexedDB: vi.fn(),
  limpiarBaseDatosMovilIndexedDB: vi.fn(),
  guardarClienteIndexedDB: vi.fn(),
  guardarTerminalInfoIndexedDB: vi.fn(),
  migrarDesdeLocalStorageSiExiste: vi.fn(),
}));

vi.mock('../api/services', () => ({
  syncApi: mockSyncApi,
  clientesApi: {},
}));

vi.mock('./mobileDb', () => mockMobileDb);

import {
  useMobileStore,
  ordenarOperacionesPendientesParaPush,
  resolverPrecioAutorizadoProducto,
  calcularTotalCarritoAutorizado,
  mezclarPorId,
} from './mobileStore';

const cargaBaseMock: CargaActivaMovil = {
  id: 'c0000000-0000-0000-0000-000000000001',
  codigo: 'CARGA-001',
  estado: 'EN_RUTA',
  fecha_salida: '2026-12-21T08:00:00.000Z',
  vehiculo: { id: 'v0000000-0000-0000-0000-000000000001', placa: 'ABC-123' },
  bodega_movil: { id: 'u0000000-0000-0000-0000-000000000002', codigo: 'BM-01', nombre: 'Bodega Móvil 1' },
  almacen_origen: { id: 'u0000000-0000-0000-0000-000000000001', codigo: 'ALM-01', nombre: 'Almacén Central' },
  items: [
    {
      producto_id: 'p0000000-0000-0000-0000-000000000001',
      producto_codigo: 'PROD-01',
      producto_nombre: 'Fertilizante Foliar 1L',
      unidad_base: 'botella',
      presentacion_factor: 12,
      cantidad_cargada_total_base: 50,
      cantidad_presentacion: 4,
      cantidad_sueltas: 2,
      stock_actual_bodega_movil: 45, // Ya descontó 5 unidades localmente por venta offline pendiente
    },
  ],
};

const opClienteNuevo: OperacionSyncLocal = {
  id: 'f0000000-0000-0000-0000-000000000001',
  tipo_operacion: 'CLIENTE_NUEVO',
  carga_distribucion_id: cargaBaseMock.id,
  cliente_id: '11111111-1111-1111-1111-111111111111',
  fecha_operacion: '2026-12-21T10:00:00.000Z',
  total: 0,
  detalles: [],
  estado_local: 'PENDIENTE',
};

const opVentaPosterior: OperacionSyncLocal = {
  id: 'f0000000-0000-0000-0000-000000000002',
  tipo_operacion: 'VENTA',
  carga_distribucion_id: cargaBaseMock.id,
  cliente_id: '11111111-1111-1111-1111-111111111111',
  cliente_nombre: 'Fundo El Roble',
  fecha_operacion: '2026-12-21T10:02:00.000Z',
  total: 125,
  metodo_pago: 'EFECTIVO',
  monto_cobrado: 125,
  detalles: [
    {
      producto_id: 'p0000000-0000-0000-0000-000000000001',
      producto_nombre: 'Fertilizante Foliar 1L',
      cantidad: 5,
      precio_unitario: 25,
      subtotal: 125,
    },
  ],
  estado_local: 'PENDIENTE',
};

describe('mobileStore Offline-First: Orden Push, Protección de Stock en Pull y Precios', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockMobileDb.actualizarColaIndexedDB.mockResolvedValue(undefined);
    mockMobileDb.remapearClientesYColaIndexedDB.mockResolvedValue(undefined);
    mockMobileDb.guardarPullIndexedDB.mockResolvedValue(undefined);
    mockMobileDb.limpiarCargaActivaIndexedDB.mockResolvedValue(undefined);

    useMobileStore.setState({
      dispositivoId: 'd0000000-0000-0000-0000-000000000001',
      codigoDispositivo: 'TERM-TEST-01',
      dispositivo: null,
      categorias: [],
      productos: [],
      presentaciones: [],
      listasPrecios: [],
      clientes: [
        {
          id: '11111111-1111-1111-1111-111111111111',
          tipo_documento: 'DNI',
          numero_documento: '45678912',
          razon_social: 'Fundo El Roble',
          lista_precio_id: 'l0000000-0000-0000-0000-000000000001',
          activo: true,
        },
      ],
      cargaActiva: structuredClone(cargaBaseMock),
      ultimaSincronizacion: null,
      colaOperaciones: [],
      isOnline: true,
      isSyncing: false,
      syncError: null,
      isLoadedFromDb: true,
    });
  });

  it('ordena la cola Push cronológicamente (más antiguo primero) y garantiza CLIENTE_NUEVO antes que VENTA', async () => {
    // En la cola local las más recientes se insertan primero (VENTA antes que CLIENTE_NUEVO)
    const ordenadas = ordenarOperacionesPendientesParaPush([
      opVentaPosterior,
      opClienteNuevo,
    ]);
    expect(ordenadas.map((o) => o.tipo_operacion)).toEqual(['CLIENTE_NUEVO', 'VENTA']);

    // Incluso con exactamente el mismo timestamp, CLIENTE_NUEVO viaja primero
    const mismoTimestamp = '2026-12-21T10:05:00.000Z';
    const ordenadasEmpate = ordenarOperacionesPendientesParaPush([
      { ...opVentaPosterior, fecha_operacion: mismoTimestamp },
      { ...opClienteNuevo, fecha_operacion: mismoTimestamp },
    ]);
    expect(ordenadasEmpate.map((o) => o.tipo_operacion)).toEqual(['CLIENTE_NUEVO', 'VENTA']);

    // Verificar en ejecutarPush() real + persistencia del remapeo de cliente_id en IndexedDB
    useMobileStore.setState({
      colaOperaciones: [opVentaPosterior, opClienteNuevo],
    });

    const realClienteId = '22222222-2222-2222-2222-222222222222';
    mockSyncApi.push.mockResolvedValue({
      total_recibidas: 2,
      total_aplicadas: 2,
      total_observadas: 0,
      total_reintentos_ignorados: 0,
      timestamp_servidor: '2026-12-21T10:03:00.000Z',
      resultados: [
        {
          id: opClienteNuevo.id,
          tipo_operacion: 'CLIENTE_NUEVO',
          estado_sync: 'APLICADA',
          ya_procesado: false,
          cliente_local_id: opClienteNuevo.cliente_id,
          cliente_id: realClienteId,
        },
        {
          id: opVentaPosterior.id,
          tipo_operacion: 'VENTA',
          estado_sync: 'APLICADA',
          ya_procesado: false,
        },
      ],
    });

    await useMobileStore.getState().ejecutarPush();

    expect(mockSyncApi.push).toHaveBeenCalledTimes(1);
    const payloadEnviado = mockSyncApi.push.mock.calls[0][0];
    expect(payloadEnviado.operaciones.map((o: any) => o.tipo_operacion)).toEqual([
      'CLIENTE_NUEVO',
      'VENTA',
    ]);

    // Verificar que el remapeo se persistió en IndexedDB y en memoria
    expect(mockMobileDb.remapearClientesYColaIndexedDB).toHaveBeenCalledTimes(1);
    expect(useMobileStore.getState().clientes[0].id).toBe(realClienteId);
    expect(
      useMobileStore.getState().colaOperaciones.find((o) => o.id === opVentaPosterior.id)
        ?.cliente_id,
    ).toBe(realClienteId);
  });

  it('NO ejecuta Pull ni sobrescribe el stock local cuando hay ventas PENDIENTE y Push falla', async () => {
    useMobileStore.setState({
      colaOperaciones: [opVentaPosterior],
      cargaActiva: structuredClone(cargaBaseMock), // stock local = 45
    });

    mockSyncApi.push.mockRejectedValue(new Error('Network Error: Sin señal'));
    mockSyncApi.pull.mockResolvedValue({
      timestamp_servidor: '2026-12-21T10:10:00.000Z',
      es_incremental: false,
      totales: {
        categorias: 0,
        productos: 0,
        presentaciones: 0,
        listas_precios: 0,
        clientes: 0,
        tiene_carga_activa: true,
      },
      datos: {
        categorias: [],
        productos: [],
        presentaciones: [],
        listas_precios: [],
        clientes: [],
        carga_activa: {
          ...structuredClone(cargaBaseMock),
          items: [
            {
              ...cargaBaseMock.items[0],
              stock_actual_bodega_movil: 50, // Stock del servidor sin descontar la venta pendiente
            },
          ],
        },
      },
    });

    await expect(useMobileStore.getState().sincronizarTodo()).rejects.toThrow(
      'Network Error: Sin señal',
    );

    // Pull jamás debió invocarse ni tocar el stock descontado localmente
    expect(mockSyncApi.pull).not.toHaveBeenCalled();
    expect(useMobileStore.getState().cargaActiva?.items[0].stock_actual_bodega_movil).toBe(45);
  });

  it('evita llamadas concurrentes duplicadas de ejecutarPush mediante lock isSyncing', async () => {
    useMobileStore.setState({
      colaOperaciones: [opVentaPosterior],
      isSyncing: true,
    });

    const res = await useMobileStore.getState().ejecutarPush();

    expect(res).toEqual({ enviadas: 0, aplicadas: 0, observadas: 0 });
    expect(mockSyncApi.push).not.toHaveBeenCalled();
  });

  it('retira registros desactivados (activo: false) al mezclar un Pull incremental', () => {
    const existentes = [
      { id: '1', nombre: 'Prod A', activo: true },
      { id: '2', nombre: 'Prod B', activo: true },
    ];
    const delta = [
      { id: '2', nombre: 'Prod B', activo: false },
      { id: '3', nombre: 'Prod C', activo: true },
    ];

    const resultado = mezclarPorId(existentes, delta);
    expect(resultado.map((r) => r.id)).toEqual(['1', '3']);
  });

  it('calcula precios y totales estrictamente desde la lista autorizada sin fallback de S/ 10', () => {
    const listaMayorista = {
      id: 'l0000000-0000-0000-0000-000000000001',
      codigo: 'MAY',
      nombre: 'Mayorista',
      activo: true,
      precio_producto: [
        { producto_id: 'p-1', precio: 32.5 },
        { producto_id: 'p-2', precio: 18.0 },
      ],
    };

    const listaMinorista = {
      id: 'l0000000-0000-0000-0000-000000000002',
      codigo: 'MIN',
      nombre: 'Minorista',
      activo: true,
      items: [{ producto_id: 'p-1', precio: 38.0 }],
    };

    const clienteMayorista: Cliente = {
      id: 'cli-1',
      tipo_documento: 'RUC',
      numero_documento: '20608945123',
      razon_social: 'Agrícola Norte S.A.C.',
      lista_precio_id: listaMayorista.id,
      activo: true,
    };

    const clienteMinorista: Cliente = {
      id: 'cli-2',
      tipo_documento: 'DNI',
      numero_documento: '12345678',
      razon_social: 'Juan Quispe',
      lista_precio_id: listaMinorista.id,
      activo: true,
    };

    // Sin cliente seleccionado -> null (jamás 10)
    expect(resolverPrecioAutorizadoProducto('p-1', null, [listaMayorista])).toBeNull();

    // Producto sin precio asignado en lista -> null (jamás 10)
    expect(
      resolverPrecioAutorizadoProducto('p-sin-precio', clienteMayorista, [listaMayorista]),
    ).toBeNull();

    // Cálculo con lista Mayorista (p-1 = 32.50 x 2 = 65.00, p-sin-precio bloqueado)
    const resMayorista = calcularTotalCarritoAutorizado(
      [
        { producto_id: 'p-1', cantidad_total_base: 2 },
        { producto_id: 'p-sin-precio', cantidad_total_base: 3 },
      ],
      clienteMayorista,
      [listaMayorista, listaMinorista],
    );
    expect(resMayorista.total).toBe(65);
    expect(resMayorista.productosSinPrecio).toEqual(['p-sin-precio']);
    expect(resMayorista.itemsConPrecio).toHaveLength(1);

    // Recálculo al cambiar a cliente Minorista (p-1 = 38.00 x 2 = 76.00; p-2 sin precio en minorista)
    const resMinorista = calcularTotalCarritoAutorizado(
      [
        { producto_id: 'p-1', cantidad_total_base: 2 },
        { producto_id: 'p-2', cantidad_total_base: 1 },
      ],
      clienteMinorista,
      [listaMayorista, listaMinorista],
    );
    expect(resMinorista.total).toBe(76);
    expect(resMinorista.productosSinPrecio).toEqual(['p-2']);
  });
});
