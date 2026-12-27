import React, { useEffect, useState } from 'react';
import { Outlet, NavLink, useNavigate } from 'react-router-dom';
import {
  Plus,
  CheckCircle2,
  RefreshCw,
  Wifi,
  WifiOff,
  LogOut,
  AlertTriangle,
  Printer,
} from 'lucide-react';
import {
  AgroAlmacenIcon,
  AgroAgronomoIcon,
  AgroCalendarioIcon,
  AgroSensoresIcon,
} from './AgroIcons';
import { useMobileStore } from '../../store/mobileStore';
import { useAuthStore } from '../../store/authStore';
import { PrinterConfigModal } from './PrinterConfigModal';
import { MobileConfirmSheet } from './MobileConfirmSheet';

export const MovilLayout: React.FC = () => {
  const navigate = useNavigate();
  const { usuario, logout } = useAuthStore();
  const [modalImpresoraOpen, setModalImpresoraOpen] = useState(false);
  const [confirmLogoutOpen, setConfirmLogoutOpen] = useState(false);
  const {
    cargaActiva,
    colaOperaciones,
    isOnline,
    isSyncing,
    syncError,
    setIsOnline,
    sincronizarTodo,
    reintentarOperacionFallida,
    inicializarTerminal,
    limpiarDatosLocales,
  } = useMobileStore();

  // Escuchar cambios de conectividad + Blindaje 1 (volver de llamada/WhatsApp) + Blindaje 2 (auto-reintento 45s)
  useEffect(() => {
    const dispararSyncSiPendientes = () => {
      const state = useMobileStore.getState();
      const hayRed = typeof navigator !== 'undefined' ? navigator.onLine : true;
      state.setIsOnline(hayRed);
      if (!hayRed || state.isSyncing) return;

      const tieneFallidas = state.colaOperaciones.some((op) => op.estado_local === 'ERROR');
      const tienePendientes = state.colaOperaciones.some((op) => op.estado_local === 'PENDIENTE');

      if (tieneFallidas) {
        state.reintentarOperacionFallida().catch(() => {});
      } else if (tienePendientes) {
        state.sincronizarTodo().catch(() => {});
      }
    };

    const handleOnline = () => {
      setIsOnline(true);
      const tieneFallidas = useMobileStore
        .getState()
        .colaOperaciones.some((op) => op.estado_local === 'ERROR');
      if (tieneFallidas) {
        reintentarOperacionFallida().catch(() => {});
      } else {
        sincronizarTodo().catch(() => {});
      }
    };
    const handleOffline = () => setIsOnline(false);

    // Blindaje 1: Al volver a la app desde una llamada, WhatsApp o desbloqueo de pantalla
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        dispararSyncSiPendientes();
      }
    };
    const handleWindowFocus = () => {
      dispararSyncSiPendientes();
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', handleWindowFocus);

    // Blindaje 2: Auto-reintento silencioso cada 45s si hay señal débil y pendientes en cola
    const autoRetryInterval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        dispararSyncSiPendientes();
      }
    }, 45_000);

    // Inicializar terminal y cargar datos
    inicializarTerminal();

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', handleWindowFocus);
      window.clearInterval(autoRetryInterval);
    };
  }, []);

  const operacionesPendientes = colaOperaciones.filter(
    (op) => op.estado_local === 'PENDIENTE' || op.estado_local === 'ERROR',
  );
  const operacionesObservadas = colaOperaciones.filter((op) => op.estado_local === 'OBSERVADA');

  const handleSincronizar = async () => {
    if (isSyncing) return;
    try {
      await sincronizarTodo();
    } catch (err: any) {
      console.warn('Error al sincronizar:', err.message);
    }
  };

  const ejecutarLogoutFinal = async () => {
    setConfirmLogoutOpen(false);
    try {
      await limpiarDatosLocales();
    } catch (err) {
      console.error('Error al limpiar IndexedDB al cerrar sesión:', err);
    }
    logout();
    navigate('/movil/login');
  };

  const handleLogout = async () => {
    if (operacionesPendientes.length > 0) {
      setConfirmLogoutOpen(true);
      return;
    }
    await ejecutarLogoutFinal();
  };

  return (
    <div className="movil-shell min-h-screen w-full flex flex-col justify-between max-w-md md:max-w-3xl lg:max-w-4xl mx-auto shadow-2xl relative overflow-x-hidden">
      {/* ========================================================================= */}
      {/* 1. CABECERA VERDE BOSQUE CURVA + PILL FLOTANTE DE ESTADO                   */}
      {/* ========================================================================= */}
      <div className="sticky top-0 z-40">
        <header className="movil-header px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-9 rounded-b-[28px] relative">
          <div className="flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <div className="w-11 h-11 shrink-0 rounded-full bg-white p-1 flex items-center justify-center shadow-md overflow-hidden">
                <img
                  src="/icons/logo-mendoza.jpg"
                  alt="Agroinversiones Mendoza"
                  className="w-full h-full object-contain"
                />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="font-extrabold text-[17px] tracking-tight text-white truncate leading-tight">
                    Mendoza EIRL
                  </span>
                  <span className="movil-badge-ruta shrink-0 text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-md bg-[#D97706] text-white shadow-sm">
                    RUTA
                  </span>
                </div>
                <p className="movil-header-subtitle text-xs truncate font-medium mt-0.5">
                  {usuario?.nombre_completo || 'Vendedor en Ruta'}
                  {cargaActiva?.vehiculo ? ` · ${cargaActiva.vehiculo.placa}` : ''}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {/* Configuración de Tiquetera Térmica Bluetooth (80mm / 58mm) */}
              <button
                type="button"
                onClick={() => setModalImpresoraOpen(true)}
                aria-label="Configurar tiquetera térmica Bluetooth"
                className="w-10 h-10 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full bg-white/15 hover:bg-white/25 text-white active:scale-95 transition-transform"
                title="Configurar Tiquetera Bluetooth (80mm)"
              >
                <Printer className="w-[19px] h-[19px]" />
              </button>

              {/* Botón de Sincronización Manual */}
              <button
                type="button"
                onClick={handleSincronizar}
                disabled={isSyncing}
                aria-label="Sincronizar con servidor central"
                className={`w-10 h-10 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full transition-transform ${
                  isSyncing
                    ? 'bg-[#D97706] text-white'
                    : 'bg-white/15 hover:bg-white/25 text-white active:scale-95'
                }`}
                title="Sincronizar con servidor central"
              >
                <RefreshCw className={`w-[19px] h-[19px] ${isSyncing ? 'animate-spin' : ''}`} />
              </button>

              {/* Salir */}
              <button
                type="button"
                onClick={handleLogout}
                aria-label="Cerrar sesión"
                className="w-10 h-10 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full bg-white/15 hover:bg-rose-600/90 text-white active:scale-95 transition-colors"
                title="Cerrar sesión"
              >
                <LogOut className="w-[19px] h-[19px]" />
              </button>
            </div>
          </div>
        </header>

        {/* Pill flotante blanca centrada sobre la curva */}
        <div className="flex justify-center px-4 -mt-5 relative z-20">
          <div className="movil-status-pill inline-flex items-center gap-3.5 rounded-full px-5 py-2.5 text-xs font-semibold">
            {/* Estado de conectividad */}
            {isOnline ? (
              <span className="flex items-center gap-1.5 text-[#134E2E] font-bold">
                <span className="relative flex h-2.5 w-2.5">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#22C55E] opacity-60"></span>
                  <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-[#22C55E]"></span>
                </span>
                <Wifi className="w-4 h-4 text-[#155B34]" />
                <span>En línea</span>
              </span>
            ) : (
              <span className="flex items-center gap-1.5 text-[#B91C1C] font-bold">
                <span className="inline-flex rounded-full h-2.5 w-2.5 bg-[#DC2626]"></span>
                <WifiOff className="w-4 h-4 text-[#DC2626]" />
                <span>Sin señal</span>
              </span>
            )}

            <span className="w-px h-4 bg-[#E5E7EB]" aria-hidden="true" />

            {/* Estado de sincronización */}
            <button
              type="button"
              onClick={() => navigate('/movil/sincronizacion')}
              className="flex items-center gap-1.5 font-bold text-xs"
            >
              {operacionesPendientes.length > 0 ? (
                <span className="text-[#B45309] flex items-center gap-1 font-extrabold">
                  <AlertTriangle className="w-3.5 h-3.5 text-[#D97706]" />
                  {operacionesPendientes.length} pendiente(s)
                </span>
              ) : operacionesObservadas.length > 0 ? (
                <span className="text-[#B91C1C] flex items-center gap-1 font-extrabold">
                  <AlertTriangle className="w-3.5 h-3.5 text-[#DC2626]" />
                  {operacionesObservadas.length} observada(s)
                </span>
              ) : (
                <span className="text-[#134E2E] flex items-center gap-1.5 font-bold">
                  <CheckCircle2 className="w-4 h-4 text-[#155B34]" />
                  <span>Sincronizado</span>
                </span>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 2. ÁREA DE CONTENIDO DINÁMICO + TARJETA DE ALERTA LIMPIA                   */}
      {/* ========================================================================= */}
      <main className="flex-1 px-4 pt-4 pb-28 overflow-y-auto movil-fade-up space-y-4">
        {syncError && (
          <div className="movil-error-card rounded-2xl px-4 py-3.5 flex items-center gap-3">
            <AlertTriangle className="w-5 h-5 text-[#DC2626] shrink-0" />
            <p className="text-[13px] text-[#1F2937] leading-snug font-medium flex-1 break-words">
              {syncError}
            </p>
            <button
              type="button"
              onClick={handleSincronizar}
              className="min-h-[44px] px-1.5 text-xs uppercase font-extrabold tracking-wide text-[#B91C1C] hover:text-[#991B1B] shrink-0 active:scale-95 transition-transform"
            >
              REINTENTAR
            </button>
          </div>
        )}

        <Outlet />
      </main>

      {/* ========================================================================= */}
      {/* 3. BARRA DE NAVEGACIÓN INFERIOR BLANCA CON ETIQUETAS + BOTÓN '+' VERDE    */}
      {/* ========================================================================= */}
      <div className="fixed bottom-0 left-0 right-0 max-w-md md:max-w-3xl lg:max-w-4xl mx-auto z-50">
        <nav
          aria-label="Navegación principal móvil"
          className="movil-nav rounded-t-[28px] px-2 md:px-6 pt-2 pb-[max(0.65rem,env(safe-area-inset-bottom))] flex items-end justify-between gap-1 md:gap-4"
        >
          <NavLink
            to="/movil/carga"
            aria-label="Mi Carga"
            title="Mi Carga"
            className={({ isActive }) =>
              `flex-1 min-h-[54px] py-1.5 px-1 rounded-2xl flex flex-col items-center justify-center gap-1 transition-all duration-200 ${
                isActive
                  ? 'movil-nav-pill-active font-extrabold'
                  : 'movil-nav-inactive font-semibold hover:text-[#134E2E] active:scale-95'
              }`
            }
          >
            <AgroAlmacenIcon className="w-[22px] h-[22px] shrink-0" />
            <span className="text-[11px] leading-none tracking-tight whitespace-nowrap">
              Mi Carga
            </span>
          </NavLink>

          <NavLink
            to="/movil/clientes"
            aria-label="Clientes"
            title="Clientes"
            className={({ isActive }) =>
              `flex-1 min-h-[54px] py-1.5 px-1 rounded-2xl flex flex-col items-center justify-center gap-1 transition-all duration-200 ${
                isActive
                  ? 'movil-nav-pill-active font-extrabold'
                  : 'movil-nav-inactive font-semibold hover:text-[#134E2E] active:scale-95'
              }`
            }
          >
            <AgroAgronomoIcon className="w-[22px] h-[22px] shrink-0" />
            <span className="text-[11px] leading-none tracking-tight whitespace-nowrap">
              Clientes
            </span>
          </NavLink>

          <NavLink
            to="/movil/venta"
            aria-label="Nueva Venta"
            title="Nueva Venta"
            className={({ isActive }) =>
              `flex flex-col items-center justify-center gap-1 mx-0.5 shrink-0 transition-transform duration-200 ${
                isActive ? 'scale-[1.03]' : 'active:scale-95'
              }`
            }
          >
            {({ isActive }) => (
              <>
                <span
                  className={`movil-cta-venta w-12 h-12 rounded-full flex items-center justify-center ${
                    isActive ? 'ring-4 ring-[#E6F4EC]' : ''
                  }`}
                >
                  <Plus className="w-6 h-6 stroke-[2.6]" />
                </span>
                <span
                  className={`text-[11px] leading-none tracking-tight whitespace-nowrap ${
                    isActive ? 'font-extrabold text-[#134E2E]' : 'font-bold text-[#1B7A43]'
                  }`}
                >
                  Venta
                </span>
              </>
            )}
          </NavLink>

          <NavLink
            to="/movil/cierre"
            aria-label="Cierre de Jornada"
            title="Cierre de Jornada"
            className={({ isActive }) =>
              `flex-1 min-h-[54px] py-1.5 px-1 rounded-2xl flex flex-col items-center justify-center gap-1 transition-all duration-200 ${
                isActive
                  ? 'movil-nav-pill-active font-extrabold'
                  : 'movil-nav-inactive font-semibold hover:text-[#134E2E] active:scale-95'
              }`
            }
          >
            <AgroCalendarioIcon className="w-[22px] h-[22px] shrink-0" />
            <span className="text-[11px] leading-none tracking-tight whitespace-nowrap">
              Cierre
            </span>
          </NavLink>

          <NavLink
            to="/movil/sincronizacion"
            aria-label="Sincronización"
            title="Sincronización"
            className={({ isActive }) =>
              `flex-1 min-h-[54px] py-1.5 px-1 rounded-2xl flex flex-col items-center justify-center gap-1 transition-all duration-200 relative ${
                isActive
                  ? 'movil-nav-pill-active font-extrabold'
                  : 'movil-nav-inactive font-semibold hover:text-[#134E2E] active:scale-95'
              }`
            }
          >
            <div className="relative">
              <AgroSensoresIcon
                className={`w-[22px] h-[22px] shrink-0 ${isSyncing ? 'animate-pulse' : ''}`}
              />
              {operacionesPendientes.length > 0 && (
                <span className="absolute -top-1.5 -right-2 bg-[#D97706] text-white font-black text-[10px] min-w-[17px] h-[17px] px-1 rounded-full flex items-center justify-center shadow">
                  {operacionesPendientes.length}
                </span>
              )}
            </div>
            <span className="text-[11px] leading-none tracking-tight whitespace-nowrap">
              Sync
            </span>
          </NavLink>
        </nav>
      </div>

      <PrinterConfigModal
        isOpen={modalImpresoraOpen}
        onClose={() => setModalImpresoraOpen(false)}
      />

      <MobileConfirmSheet
        isOpen={confirmLogoutOpen}
        title="Sincronización obligatoria antes de salir"
        message={`Tiene ${operacionesPendientes.length} operación(es) pendiente(s) en este dispositivo. Por seguridad de caja e inventario, no se permite cerrar sesión hasta sincronizarlas con señal.`}
        confirmLabel="Ir a Sincronizar"
        cancelLabel="Volver"
        variant="primary"
        onConfirm={() => {
          setConfirmLogoutOpen(false);
          navigate('/movil/sincronizacion');
        }}
        onCancel={() => setConfirmLogoutOpen(false)}
      />
    </div>
  );
};
