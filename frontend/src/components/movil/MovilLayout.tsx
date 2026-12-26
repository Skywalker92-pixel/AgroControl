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
    inicializarTerminal,
    limpiarDatosLocales,
  } = useMobileStore();

  // Escuchar cambios de conectividad de red del navegador
  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      sincronizarTodo().catch(() => {});
    };
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    // Inicializar terminal y cargar datos
    inicializarTerminal();

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const operacionesPendientes = colaOperaciones.filter((op) => op.estado_local === 'PENDIENTE');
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
    <div className="movil-shell min-h-screen w-full flex flex-col justify-between max-w-md mx-auto shadow-2xl relative overflow-x-hidden">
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
                title="Configurar Tiquetera Bluetooth (80mm / 58mm)"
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
      {/* 3. BARRA DE NAVEGACIÓN INFERIOR BLANCA CON PILL MENTA + BOTÓN '+' VERDE   */}
      {/* ========================================================================= */}
      <div className="fixed bottom-0 left-0 right-0 max-w-md mx-auto z-50">
        <nav
          aria-label="Navegación principal móvil"
          className="movil-nav rounded-t-[28px] px-3 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] flex items-center justify-between gap-1"
        >
          <NavLink
            to="/movil/carga"
            aria-label="Mi Carga"
            title="Mi Carga"
            className={({ isActive }) =>
              `flex-1 min-h-[48px] rounded-full flex items-center justify-center transition-all duration-200 ${
                isActive
                  ? 'movil-nav-pill-active'
                  : 'movil-nav-inactive hover:text-[#134E2E] active:scale-95'
              }`
            }
          >
            <AgroAlmacenIcon className="w-6 h-6" />
          </NavLink>

          <NavLink
            to="/movil/clientes"
            aria-label="Clientes"
            title="Clientes"
            className={({ isActive }) =>
              `flex-1 min-h-[48px] rounded-full flex items-center justify-center transition-all duration-200 ${
                isActive
                  ? 'movil-nav-pill-active'
                  : 'movil-nav-inactive hover:text-[#134E2E] active:scale-95'
              }`
            }
          >
            <AgroAgronomoIcon className="w-6 h-6" />
          </NavLink>

          <NavLink
            to="/movil/venta"
            aria-label="Nueva Venta"
            title="Nueva Venta"
            className={({ isActive }) =>
              `movil-cta-venta w-14 h-14 mx-1 shrink-0 rounded-full flex items-center justify-center transition-transform duration-200 ${
                isActive ? 'scale-105 ring-4 ring-[#E6F4EC]' : 'active:scale-95'
              }`
            }
          >
            <Plus className="w-7 h-7 stroke-[2.5]" />
          </NavLink>

          <NavLink
            to="/movil/cierre"
            aria-label="Cierre de Jornada"
            title="Cierre de Jornada"
            className={({ isActive }) =>
              `flex-1 min-h-[48px] rounded-full flex items-center justify-center transition-all duration-200 ${
                isActive
                  ? 'movil-nav-pill-active'
                  : 'movil-nav-inactive hover:text-[#134E2E] active:scale-95'
              }`
            }
          >
            <AgroCalendarioIcon className="w-6 h-6" />
          </NavLink>

          <NavLink
            to="/movil/sincronizacion"
            aria-label="Sincronización"
            title="Sincronización"
            className={({ isActive }) =>
              `flex-1 min-h-[48px] rounded-full flex items-center justify-center transition-all duration-200 relative ${
                isActive
                  ? 'movil-nav-pill-active'
                  : 'movil-nav-inactive hover:text-[#134E2E] active:scale-95'
              }`
            }
          >
            <div className="relative">
              <AgroSensoresIcon className={`w-6 h-6 ${isSyncing ? 'animate-pulse' : ''}`} />
              {operacionesPendientes.length > 0 && (
                <span className="absolute -top-1.5 -right-2 bg-[#D97706] text-white font-black text-[10px] min-w-[18px] h-[18px] px-1 rounded-full flex items-center justify-center shadow">
                  {operacionesPendientes.length}
                </span>
              )}
            </div>
          </NavLink>
        </nav>
      </div>

      <PrinterConfigModal
        isOpen={modalImpresoraOpen}
        onClose={() => setModalImpresoraOpen(false)}
      />

      <MobileConfirmSheet
        isOpen={confirmLogoutOpen}
        title="Operaciones sin sincronizar"
        message={`Tiene ${operacionesPendientes.length} operación(es) pendiente(s) en este dispositivo. Si cierra sesión ahora se limpiarán los datos locales para proteger la cuenta. Se recomienda sincronizar primero.`}
        confirmLabel="Cerrar sesión"
        cancelLabel="Cancelar"
        variant="danger"
        onConfirm={ejecutarLogoutFinal}
        onCancel={() => setConfirmLogoutOpen(false)}
      />
    </div>
  );
};
