import { create } from 'zustand';
import {
  Categoria,
  Cliente,
  Producto,
  CargaActivaMovil,
  OperacionSyncLocal,
  DetalleOperacionSync,
  DispositivoMovil,
} from '../types';
import { syncApi, clientesApi } from '../api/services';
import {
  cargarEstadoOfflineCompleto,
  guardarVentaAtomicaIndexedDB,
  guardarPullIndexedDB,
  actualizarColaIndexedDB,
  remapearClientesYColaIndexedDB,
  limpiarSincronizadasIndexedDB,
  limpiarCargaActivaIndexedDB,
  limpiarBaseDatosMovilIndexedDB,
  guardarClienteIndexedDB,
  guardarTerminalInfoIndexedDB,
  migrarDesdeLocalStorageSiExiste,
} from './mobileDb';

// Generador de UUID para clientes sin crypto.randomUUID (compatibilidad amplia)
export const generarUUID = (): string => {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
};

interface MobileState {
  // Identidad del Terminal
  codigoDispositivo: string;
  dispositivoId: string | null;
  dispositivo: DispositivoMovil | null;

  // Catálogos Maestros Offline
  categorias: Categoria[];
  productos: Producto[];
  presentaciones: any[];
  listasPrecios: any[];
  clientes: Cliente[];
  cargaActiva: CargaActivaMovil | null;
  ultimaSincronizacion: string | null;

  // Cola de Operaciones Offline (operaciones_pendientes_queue en IndexedDB)
  colaOperaciones: OperacionSyncLocal[];

  // Estados de Conectividad, Hidratación y Sincronización
  isOnline: boolean;
  isSyncing: boolean;
  syncError: string | null;
  isLoadedFromDb: boolean;

  // Acciones
  setIsOnline: (online: boolean) => void;
  cargarDesdeIndexedDB: () => Promise<void>;
  inicializarTerminal: () => Promise<void>;
  vincularTerminal: (modelo?: string, trabajadorId?: string) => Promise<DispositivoMovil>;
  ejecutarPull: (forzarCompleto?: boolean) => Promise<void>;
  sincronizarPull: (forzarCompleto?: boolean) => Promise<void>;
  ejecutarPush: () => Promise<{ enviadas: number; aplicadas: number; observadas: number }>;
  sincronizarTodo: () => Promise<void>;

  // Registro de Operaciones Locales con Salvaguarda Atómica en IndexedDB
  registrarVentaLocal: (params: {
    clienteId: string;
    clienteNombre: string;
    detalles: DetalleOperacionSync[];
    metodoPago: 'EFECTIVO' | 'YAPE' | 'PLIN' | 'TRANSFERENCIA' | 'PENDIENTE';
    montoCobrado: number;
    observaciones?: string;
  }) => Promise<OperacionSyncLocal>;

  registrarClienteRapido: (datos: {
    numero_documento: string;
    razon_social: string;
    direccion?: string;
    telefono?: string;
  }) => Promise<Cliente>;

  registrarDevolucionLocal: (params: {
    productoId: string;
    productoNombre: string;
    cantidad: number;
    motivo: string;
    clienteId?: string;
    clienteNombre?: string;
  }) => Promise<OperacionSyncLocal>;

  limpiarHistorialSincronizado: () => Promise<void>;
  limpiarDatosLocales: () => Promise<void>;
  reintentarOperacionFallida: (operacionId?: string) => Promise<void>;
}

export const useMobileStore = create<MobileState>((set, get) => {
  // Inicialización de código de dispositivo sincronizado en fallback
  const initCodigoDispositivo = (() => {
    if (typeof window === 'undefined' || !window.localStorage) {
      return 'TERM-ANDRO-1001';
    }
    let code = localStorage.getItem('agrocontrol_movil_device_code');
    if (!code) {
      const randomSuffix = Math.floor(1000 + Math.random() * 9000);
      code = `TERM-ANDRO-${randomSuffix}`;
      localStorage.setItem('agrocontrol_movil_device_code', code);
    }
    return code;
  })();

  const initDeviceId =
    typeof window !== 'undefined' && window.localStorage
      ? localStorage.getItem('agrocontrol_movil_device_id')
      : null;

  return {
    codigoDispositivo: initCodigoDispositivo,
    dispositivoId: initDeviceId,
    dispositivo: null,

    categorias: [],
    productos: [],
    presentaciones: [],
    listasPrecios: [],
    clientes: [],
    cargaActiva: null,
    ultimaSincronizacion: null,

    colaOperaciones: [],

    isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
    isSyncing: false,
    syncError: null,
    isLoadedFromDb: false,

    setIsOnline: (online) => set({ isOnline: online }),

    /**
     * Hidrata el estado en memoria desde las tablas de IndexedDB
     */
    cargarDesdeIndexedDB: async () => {
      try {
        await migrarDesdeLocalStorageSiExiste();
        const estadoDb = await cargarEstadoOfflineCompleto();

        set({
          categorias: estadoDb.catalogo.categorias || [],
          productos: estadoDb.catalogo.productos || [],
          presentaciones: estadoDb.catalogo.presentaciones || [],
          listasPrecios: estadoDb.catalogo.listasPrecios || [],
          clientes: estadoDb.clientes || [],
          cargaActiva: estadoDb.cargaActiva || null,
          colaOperaciones: estadoDb.colaOperaciones || [],
          ultimaSincronizacion: estadoDb.ultimaSync || null,
          dispositivoId: estadoDb.deviceId || get().dispositivoId,
          codigoDispositivo: estadoDb.deviceCode || get().codigoDispositivo,
          dispositivo: estadoDb.deviceInfo || get().dispositivo,
          isLoadedFromDb: true,
        });
      } catch (err: any) {
        console.error('Error al cargar datos desde IndexedDB:', err);
      }
    },

    inicializarTerminal: async () => {
      // 1. Cargar datos transaccionales desde IndexedDB
      await get().cargarDesdeIndexedDB();

      const { dispositivoId, vincularTerminal, ejecutarPull, isOnline } = get();
      if (!dispositivoId) {
        try {
          await vincularTerminal();
        } catch (err: any) {
          console.warn('Registro de terminal postergado por modo offline:', err.message);
        }
      }
      if (isOnline) {
        try {
          await ejecutarPull();
        } catch (err: any) {
          console.warn('Descarga inicial postergada por falta de red:', err.message);
        }
      }
    },

    vincularTerminal: async (modelo = 'Terminal Móvil Android', trabajadorId) => {
      const { codigoDispositivo } = get();
      try {
        const res = await syncApi.registrarDispositivo({
          codigo_dispositivo: codigoDispositivo,
          modelo,
          sistema_operativo: 'Android 14',
          version_app: '1.0.0-rc1',
          trabajador_id: trabajadorId,
          activo: true,
          autorizado: true,
        });

        const dev = res.dispositivo;

        // Persistir en IndexedDB y fallback local
        await guardarTerminalInfoIndexedDB(dev);
        if (typeof window !== 'undefined' && window.localStorage) {
          localStorage.setItem('agrocontrol_movil_device_id', dev.id);
          localStorage.setItem('agrocontrol_movil_device_code', dev.codigo_dispositivo);
        }

        set({ dispositivoId: dev.id, dispositivo: dev });
        return dev;
      } catch (error: any) {
        console.error('Error al registrar terminal:', error);
        throw error;
      }
    },

    ejecutarPull: async (forzarCompleto = false) => {
      if (get().isSyncing) return;

      const { ultimaSincronizacion, dispositivoId, codigoDispositivo } = get();
      set({ isSyncing: true, syncError: null });

      try {
        const timestampFiltro = forzarCompleto ? undefined : ultimaSincronizacion || undefined;
        const respuesta = await syncApi.pull(
          {
            ultima_sincronizacion: timestampFiltro,
            dispositivo_id: dispositivoId || undefined,
            codigo_dispositivo: codigoDispositivo,
          },
          dispositivoId || undefined,
        );

        const nuevasCategorias = forzarCompleto
          ? respuesta.datos.categorias.filter((c) => c.activo !== false)
          : mezclarPorId(get().categorias, respuesta.datos.categorias);

        const nuevosProductos = forzarCompleto
          ? respuesta.datos.productos.filter((p) => p.activo !== false)
          : mezclarPorId(get().productos, respuesta.datos.productos);

        const nuevasPresentaciones = forzarCompleto
          ? respuesta.datos.presentaciones.filter((p: any) => p.activo !== false)
          : mezclarPorId(get().presentaciones, respuesta.datos.presentaciones);

        const nuevasListas = forzarCompleto
          ? respuesta.datos.listas_precios.filter((l: any) => l.activo !== false)
          : mezclarPorId(get().listasPrecios, respuesta.datos.listas_precios);

        const clientesMezclados = forzarCompleto
          ? respuesta.datos.clientes.filter((c) => c.activo !== false)
          : mezclarPorId(get().clientes, respuesta.datos.clientes);

        // Propagar precios actualizados desde listas_precios a cada cliente.lista_precio.items
        const mapaListas = new Map<string, any>(nuevasListas.map((lp: any) => [lp.id, lp]));
        const nuevosClientes = clientesMezclados.map((cli) => {
          const lp = mapaListas.get(cli.lista_precio_id);
          if (!lp) return cli;
          const items = lp.items ?? lp.precio_producto ?? cli.lista_precio?.items;
          return {
            ...cli,
            lista_precio: {
              ...(cli.lista_precio ?? {
                id: lp.id,
                codigo: lp.codigo,
                nombre: lp.nombre,
                activo: lp.activo,
              }),
              id: lp.id,
              codigo: lp.codigo,
              nombre: lp.nombre,
              activo: lp.activo,
              items,
            },
          };
        });

        const catalogoActualizado = {
          categorias: nuevasCategorias,
          productos: nuevosProductos,
          presentaciones: nuevasPresentaciones,
          listasPrecios: nuevasListas,
        };

        // OBS-MOB-NEW-01: Verificación explícita de carga_activa
        let cargaActualizada: CargaActivaMovil | null = null;
        if (respuesta.datos.carga_activa === null) {
          // La carga fue liquidada o el vendedor no tiene ruta activa:
          // Limpia el registro en IndexedDB y el estado en memoria sin hacer fallback a get().cargaActiva
          await limpiarCargaActivaIndexedDB();
          cargaActualizada = null;
        } else if (respuesta.datos.carga_activa !== undefined) {
          cargaActualizada = respuesta.datos.carga_activa;
        } else {
          cargaActualizada = get().cargaActiva;
        }

        // Guardar de forma transaccional en IndexedDB
        await guardarPullIndexedDB({
          catalogo: catalogoActualizado,
          clientes: nuevosClientes,
          cargaActiva: cargaActualizada,
          ultimaSync: respuesta.timestamp_servidor,
        });

        set({
          categorias: nuevasCategorias,
          productos: nuevosProductos,
          presentaciones: nuevasPresentaciones,
          listasPrecios: nuevasListas,
          clientes: nuevosClientes,
          cargaActiva: cargaActualizada,
          ultimaSincronizacion: respuesta.timestamp_servidor,
          isSyncing: false,
          syncError: null,
        });
      } catch (error: any) {
        const msg = error.response?.data?.message || error.message || 'Error al descargar datos';
        set({ isSyncing: false, syncError: msg });
        throw error;
      }
    },

    sincronizarPull: async (forzarCompleto = false) => {
      return get().ejecutarPull(forzarCompleto);
    },

    ejecutarPush: async () => {
      // Lock de concurrencia para evitar lotes duplicados simultáneos
      if (get().isSyncing) {
        return { enviadas: 0, aplicadas: 0, observadas: 0 };
      }

      const { colaOperaciones, dispositivoId, codigoDispositivo } = get();
      // Ordenar cronológicamente del más antiguo al más reciente para que
      // CLIENTE_NUEVO viaje siempre antes que cualquier VENTA asociada.
      const pendientes = ordenarOperacionesPendientesParaPush(colaOperaciones);

      if (pendientes.length === 0) {
        return { enviadas: 0, aplicadas: 0, observadas: 0 };
      }

      set({ isSyncing: true, syncError: null });

      try {
        const payload = {
          dispositivo_id: dispositivoId || undefined,
          codigo_dispositivo: codigoDispositivo,
          operaciones: pendientes.map((op) => ({
            id: op.id,
            tipo_operacion: op.tipo_operacion,
            carga_distribucion_id: op.carga_distribucion_id || undefined,
            cliente_id: op.cliente_id || undefined,
            fecha_operacion: op.fecha_operacion,
            total: op.total || 0,
            datos: (op as any).payload || (op as any).datos,
            detalles: (op.detalles || []).map((d) => ({
              producto_id: d.producto_id,
              presentacion_id: d.presentacion_id || undefined,
              cantidad: d.cantidad,
              precio_unitario: d.precio_unitario,
              subtotal: d.subtotal,
            })),
            observaciones: op.observaciones,
            metadatos: {
              metodo_pago: op.metodo_pago,
              monto_cobrado: op.monto_cobrado,
              cliente_nombre: op.cliente_nombre,
            },
          })),
        };

        const res = await syncApi.push(payload, dispositivoId || undefined);

        // Mapear resultados a la cola local (usando estado más reciente por seguridad)
        const mapaResultados = new Map(res.resultados.map((r) => [r.id, r]));
        const timestampNow = new Date().toISOString();

        // Recolectar remapeos cliente_local_id -> cliente_id real
        const mapaRemapClientes = new Map<string, string>();
        res.resultados.forEach((r) => {
          if (
            r.tipo_operacion === 'CLIENTE_NUEVO' &&
            r.cliente_id &&
            r.cliente_local_id &&
            r.cliente_id !== r.cliente_local_id
          ) {
            mapaRemapClientes.set(r.cliente_local_id, r.cliente_id);
          }
        });

        let clientesLocales = get().clientes;
        if (mapaRemapClientes.size > 0) {
          const clientesMap = new Map<string, Cliente>();
          for (const cli of clientesLocales) {
            const realId = mapaRemapClientes.get(cli.id);
            const actualizado = realId ? { ...cli, id: realId } : cli;
            clientesMap.set(actualizado.id, actualizado);
          }
          clientesLocales = Array.from(clientesMap.values());
        }

        const colaActualizada = get().colaOperaciones.map((op) => {
          const resultado = mapaResultados.get(op.id);
          const clienteRemapeado =
            op.cliente_id && mapaRemapClientes.has(op.cliente_id)
              ? mapaRemapClientes.get(op.cliente_id)
              : op.cliente_id;

          if (resultado) {
            return {
              ...op,
              cliente_id: clienteRemapeado,
              estado_local:
                resultado.estado_sync === 'APLICADA'
                  ? ('SINCRONIZADA' as const)
                  : ('OBSERVADA' as const),
              motivo_observacion: resultado.motivo_observacion || null,
              fecha_sincronizacion: timestampNow,
            };
          }

          if (clienteRemapeado !== op.cliente_id) {
            return {
              ...op,
              cliente_id: clienteRemapeado,
            };
          }

          return op;
        });

        // Persistir remapeo de clientes + cola en IndexedDB atómicamente
        if (mapaRemapClientes.size > 0) {
          const remaps = Array.from(mapaRemapClientes.entries()).map(([localId, realId]) => ({
            localId,
            realId,
          }));
          await remapearClientesYColaIndexedDB(remaps, clientesLocales, colaActualizada);
        } else {
          await actualizarColaIndexedDB(colaActualizada);
        }

        set({
          clientes: clientesLocales,
          colaOperaciones: colaActualizada,
          isSyncing: false,
          syncError: null,
        });

        return {
          enviadas: pendientes.length,
          aplicadas: res.total_aplicadas,
          observadas: res.total_observadas,
        };
      } catch (error: any) {
        const msg = error.response?.data?.message || error.message || 'Error al enviar operaciones';
        set({ isSyncing: false, syncError: msg });
        throw error;
      }
    },

    sincronizarTodo: async () => {
      if (get().isSyncing) return;

      // 1. Enviar transacciones pendientes primero (push).
      // Si falla el push, abortar y NO ejecutar pull encima para evitar
      // sobrescribir el stock local descontado y causar sobreventa offline.
      await get().ejecutarPush();

      const quedanPendientes = get().colaOperaciones.some(
        (op) => op.estado_local === 'PENDIENTE',
      );
      if (quedanPendientes) {
        return;
      }

      // 2. Solo si el push completó sin pendientes, descargar actualizaciones (pull)
      await get().ejecutarPull();
    },

    registrarVentaLocal: async ({
      clienteId,
      clienteNombre,
      detalles,
      metodoPago,
      montoCobrado,
      observaciones,
    }) => {
      const { cargaActiva, colaOperaciones, isOnline, ejecutarPush } = get();

      if (!cargaActiva) {
        throw new Error('No cuenta con una carga de distribución activa asignada para operar en ruta.');
      }

      // Validar disponibilidad de stock en la Bodega Móvil local
      for (const d of detalles) {
        const itemEnCarga = cargaActiva.items.find((i) => i.producto_id === d.producto_id);
        const stockDisponible = itemEnCarga ? itemEnCarga.stock_actual_bodega_movil : 0;
        if (d.cantidad > stockDisponible) {
          throw new Error(
            `Stock insuficiente en bodega móvil para '${d.producto_nombre}'. Disponible: ${stockDisponible} unidades, Solicitado: ${d.cantidad}`,
          );
        }
      }

      const totalVenta = Number(detalles.reduce((acc, d) => acc + d.subtotal, 0).toFixed(2));
      const operacionId = generarUUID();
      const fechaOperacion = new Date().toISOString();

      const nuevaOperacion: OperacionSyncLocal = {
        id: operacionId,
        tipo_operacion: 'VENTA',
        carga_distribucion_id: cargaActiva.id,
        cliente_id: clienteId,
        cliente_nombre: clienteNombre,
        fecha_operacion: fechaOperacion,
        total: totalVenta,
        detalles,
        metodo_pago: metodoPago,
        monto_cobrado: montoCobrado,
        observaciones,
        estado_local: 'PENDIENTE',
      };

      // 1. DESCUENTO ATÓMICO EN LA BODEGA MÓVIL LOCAL
      const cargaActualizada: CargaActivaMovil = {
        ...cargaActiva,
        items: cargaActiva.items.map((item) => {
          const det = detalles.find((d) => d.producto_id === item.producto_id);
          if (det) {
            return {
              ...item,
              stock_actual_bodega_movil: Number(
                (item.stock_actual_bodega_movil - det.cantidad).toFixed(3),
              ),
            };
          }
          return item;
        }),
      };

      // 2. SALVAGUARDA LOCAL ATÓMICA EN INDEXEDDB
      // Escribe la carga actualizada y la nueva operación en operaciones_pendientes_queue
      // dentro de una única transacción readwrite ACID antes de intentar cualquier sincronización de red.
      await guardarVentaAtomicaIndexedDB(cargaActualizada, nuevaOperacion);

      const colaActualizada = [nuevaOperacion, ...colaOperaciones];

      set({
        cargaActiva: cargaActualizada,
        colaOperaciones: colaActualizada,
      });

      // 3. INTENTO DE SINCRONIZACIÓN EN SEGUNDO PLANO (SI HAY CONEXIÓN)
      if (isOnline) {
        setTimeout(() => {
          ejecutarPush().catch((err) => {
            console.log('Operación salvaguardada en IndexedDB. Sincronización diferida:', err.message);
          });
        }, 100);
      }

      return nuevaOperacion;
    },

    registrarDevolucionLocal: async ({
      productoId,
      productoNombre,
      cantidad,
      motivo,
      clienteId,
      clienteNombre,
    }) => {
      const { cargaActiva, colaOperaciones, isOnline, ejecutarPush } = get();
      if (!cargaActiva) {
        throw new Error('No hay una carga EN RUTA activa para registrar devoluciones.');
      }
      if (!Number.isFinite(cantidad) || cantidad <= 0) {
        throw new Error('La cantidad devuelta debe ser mayor a cero.');
      }
      if (!motivo || motivo.trim().length < 3) {
        throw new Error('Ingrese un motivo válido para la devolución (mínimo 3 caracteres).');
      }

      const operacionId = generarUUID();
      const fechaOperacion = new Date().toISOString();

      const nuevaOperacion: OperacionSyncLocal = {
        id: operacionId,
        tipo_operacion: 'DEVOLUCION',
        carga_distribucion_id: cargaActiva.id,
        cliente_id: clienteId,
        cliente_nombre: clienteNombre || 'Devolución en Ruta',
        fecha_operacion: fechaOperacion,
        total: 0,
        detalles: [
          {
            producto_id: productoId,
            producto_nombre: productoNombre,
            cantidad,
            precio_unitario: 0,
            subtotal: 0,
          },
        ],
        observaciones: motivo.trim(),
        estado_local: 'PENDIENTE',
      };

      const cargaActualizada: CargaActivaMovil = {
        ...cargaActiva,
        items: cargaActiva.items.map((item) =>
          item.producto_id === productoId
            ? {
                ...item,
                stock_actual_bodega_movil: Number(
                  (item.stock_actual_bodega_movil + cantidad).toFixed(3),
                ),
              }
            : item,
        ),
      };

      await guardarVentaAtomicaIndexedDB(cargaActualizada, nuevaOperacion);

      const colaActualizada = [nuevaOperacion, ...colaOperaciones];
      set({
        cargaActiva: cargaActualizada,
        colaOperaciones: colaActualizada,
      });

      if (isOnline) {
        setTimeout(() => {
          ejecutarPush().catch((err) => {
            console.log('Devolución guardada en IndexedDB. Sincronización diferida:', err.message);
          });
        }, 100);
      }

      return nuevaOperacion;
    },

    registrarClienteRapido: async ({ numero_documento, razon_social, direccion, telefono }) => {
      const { clientes, listasPrecios, colaOperaciones, isOnline, ejecutarPush } = get();

      // Lista de precio por defecto (PRIMERA DISPONIBLE O DEFAULT)
      const listaDefectoId = listasPrecios[0]?.id || '00000000-0000-0000-0000-000000000001';

      const nuevoCliente: Cliente = {
        id: generarUUID(),
        tipo_documento: numero_documento.length === 11 ? 'RUC' : 'DNI',
        numero_documento,
        razon_social,
        direccion: direccion || 'En ruta',
        telefono: telefono || '',
        lista_precio_id: listaDefectoId,
        activo: true,
      };

      // Guardar en IndexedDB
      await guardarClienteIndexedDB(nuevoCliente);

      // Encolar operación de sincronización explícita CLIENTE_NUEVO (OBS-MOB-03)
      const opCliente: OperacionSyncLocal = {
        id: generarUUID(),
        tipo_operacion: 'CLIENTE_NUEVO' as any,
        carga_distribucion_id: get().cargaActiva?.id || '',
        cliente_id: nuevoCliente.id,
        fecha_operacion: new Date().toISOString(),
        total: 0,
        detalles: [],
        observaciones: `Cliente nuevo registrado en ruta: ${razon_social}`,
        estado_local: 'PENDIENTE',
        reintentos: 0,
        creado_en: new Date().toISOString(),
        payload: {
          cliente_local_id: nuevoCliente.id,
          tipo_documento: nuevoCliente.tipo_documento,
          numero_documento: nuevoCliente.numero_documento,
          razon_social: nuevoCliente.razon_social,
          direccion: nuevoCliente.direccion,
          telefono: nuevoCliente.telefono,
          lista_precio_id: nuevoCliente.lista_precio_id,
        },
      } as any;

      const colaActualizada = [opCliente, ...colaOperaciones];
      const clientesActualizados = [nuevoCliente, ...clientes];

      set({
        clientes: clientesActualizados,
        colaOperaciones: colaActualizada,
      });

      await actualizarColaIndexedDB(colaActualizada);

      // Si hay conexión, intentar sincronizar de inmediato
      if (isOnline) {
        setTimeout(() => {
          ejecutarPush().catch((err) => {
            console.log('Cliente encolado localmente. Sincronización diferida:', err.message);
          });
        }, 100);
      }

      return nuevoCliente;
    },

    limpiarHistorialSincronizado: async () => {
      await limpiarSincronizadasIndexedDB();
      const { colaOperaciones } = get();
      const soloPendientesUObservadas = colaOperaciones.filter(
        (op) => op.estado_local !== 'SINCRONIZADA',
      );
      set({ colaOperaciones: soloPendientesUObservadas });
    },

    limpiarDatosLocales: async () => {
      await limpiarBaseDatosMovilIndexedDB();
      if (typeof window !== 'undefined' && window.localStorage) {
        localStorage.removeItem('agrocontrol_movil_device_id');
      }
      set({
        dispositivoId: null,
        dispositivo: null,
        categorias: [],
        productos: [],
        presentaciones: [],
        listasPrecios: [],
        clientes: [],
        cargaActiva: null,
        ultimaSincronizacion: null,
        colaOperaciones: [],
        syncError: null,
        isLoadedFromDb: false,
      });
    },

    reintentarOperacionFallida: async (operacionId?: string) => {
      const { colaOperaciones, ejecutarPush } = get();
      const tieneFallidas = colaOperaciones.some(
        (op) =>
          (operacionId ? op.id === operacionId : true) &&
          op.estado_local === 'ERROR',
      );

      if (tieneFallidas) {
        const colaReencolada = colaOperaciones.map((op) => {
          if ((operacionId ? op.id === operacionId : true) && op.estado_local === 'ERROR') {
            return {
              ...op,
              estado_local: 'PENDIENTE' as const,
              motivo_observacion: null,
            };
          }
          return op;
        });

        await actualizarColaIndexedDB(colaReencolada);
        set({ colaOperaciones: colaReencolada, syncError: null });
      }

      await ejecutarPush();
    },
  };
});

// Inicialización asíncrona inmediata al cargar el módulo
if (typeof window !== 'undefined') {
  useMobileStore.getState().cargarDesdeIndexedDB().catch((e) => {
    console.warn('Inicialización de IndexedDB diferida:', e);
  });
}

// Helper puro para ordenar la cola pendiente de Push cronológicamente
// (más antiguo a más reciente, garantizando CLIENTE_NUEVO antes que VENTA)
export function ordenarOperacionesPendientesParaPush(
  operaciones: OperacionSyncLocal[],
): OperacionSyncLocal[] {
  return [...operaciones]
    .filter((op) => op.estado_local === 'PENDIENTE')
    .sort((a, b) => {
      const diff =
        new Date(a.fecha_operacion).getTime() - new Date(b.fecha_operacion).getTime();
      if (diff !== 0) return diff;
      if (a.tipo_operacion === 'CLIENTE_NUEVO' && b.tipo_operacion !== 'CLIENTE_NUEVO') {
        return -1;
      }
      if (b.tipo_operacion === 'CLIENTE_NUEVO' && a.tipo_operacion !== 'CLIENTE_NUEVO') {
        return 1;
      }
      return 0;
    });
}

// Helper puro para resolver precio autorizado sin fallback hardcodeado
export function resolverPrecioAutorizadoProducto(
  productoId: string,
  cliente: Cliente | null,
  listasPrecios: any[],
): number | null {
  if (!cliente) return null;

  const itemsCliente = cliente.lista_precio?.items;
  if (Array.isArray(itemsCliente)) {
    const encontrado = itemsCliente.find((ip: any) => ip.producto_id === productoId);
    if (encontrado && Number.isFinite(Number(encontrado.precio)) && Number(encontrado.precio) > 0) {
      return Number(encontrado.precio);
    }
  }

  const listaStore = listasPrecios.find((lp: any) => lp.id === cliente.lista_precio_id);
  const itemsLista = listaStore?.items ?? listaStore?.precio_producto;
  if (Array.isArray(itemsLista)) {
    const encontrado = itemsLista.find((ip: any) => ip.producto_id === productoId);
    if (encontrado && Number.isFinite(Number(encontrado.precio)) && Number(encontrado.precio) > 0) {
      return Number(encontrado.precio);
    }
  }

  return null;
}

// Helper puro para calcular totales de carrito solo con precios autorizados
export function calcularTotalCarritoAutorizado(
  lineas: Array<{ producto_id: string; cantidad_total_base: number }>,
  cliente: Cliente | null,
  listasPrecios: any[],
): {
  total: number;
  itemsConPrecio: Array<{
    producto_id: string;
    cantidad_total_base: number;
    precio_unitario: number;
    subtotal: number;
  }>;
  productosSinPrecio: string[];
} {
  const itemsConPrecio: Array<{
    producto_id: string;
    cantidad_total_base: number;
    precio_unitario: number;
    subtotal: number;
  }> = [];
  const productosSinPrecio: string[] = [];

  for (const linea of lineas) {
    const precio = resolverPrecioAutorizadoProducto(linea.producto_id, cliente, listasPrecios);
    if (precio === null) {
      productosSinPrecio.push(linea.producto_id);
      continue;
    }
    const subtotal = Number((linea.cantidad_total_base * precio).toFixed(2));
    itemsConPrecio.push({
      producto_id: linea.producto_id,
      cantidad_total_base: linea.cantidad_total_base,
      precio_unitario: precio,
      subtotal,
    });
  }

  const total = Number(
    itemsConPrecio.reduce((acc, it) => acc + it.subtotal, 0).toFixed(2),
  );

  return { total, itemsConPrecio, productosSinPrecio };
}

// Helper para mezclar arreglos por propiedad id, retirando registros desactivados (activo === false)
export function mezclarPorId<T extends { id: string; activo?: boolean }>(
  existentes: T[],
  nuevos: T[],
): T[] {
  const mapa = new Map<string, T>(existentes.map((e) => [e.id, e]));
  for (const n of nuevos) {
    if (n.activo === false) {
      mapa.delete(n.id);
    } else {
      mapa.set(n.id, n);
    }
  }
  return Array.from(mapa.values());
}
