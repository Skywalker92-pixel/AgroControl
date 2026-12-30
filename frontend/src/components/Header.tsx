import React, { useEffect } from 'react';
import {
  Warehouse,
  LogOut,
  User,
  ChevronDown,
  Menu,
  HelpCircle,
} from 'lucide-react';
import { useAuthStore } from '../store/authStore';
import { useWarehouseStore } from '../store/warehouseStore';
import { ubicacionesApi } from '../api/services';
import { ThemeToggle } from './ui/ThemeToggle';

export interface HeaderProps {
  onMenuClick?: () => void;
  onOpenHelp?: () => void;
  onOpenProfile?: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  onMenuClick,
  onOpenHelp,
  onOpenProfile,
}) => {
  const { usuario, logout } = useAuthStore();
  const { almacenActivo, almacenes, setAlmacenActivo, setAlmacenes } =
    useWarehouseStore();

  useEffect(() => {
    ubicacionesApi
      .listar()
      .then((data) => {
        setAlmacenes(data);
      })
      .catch((err) => {
        console.error('Error al cargar almacenes:', err);
      });
  }, [setAlmacenes]);

  const rolLabels: Record<string, string> = {
    ADMINISTRADOR_PROPIETARIO: 'Propietario',
    ADMINISTRADOR_SECUNDARIO: 'Admin Secundario',
    OPERADOR_ALMACEN: 'Operador Almacén',
    VENDEDOR: 'Vendedor',
  };

  const rolLabel = usuario?.rol ? rolLabels[usuario.rol] || usuario.rol : '';

  return (
    <header className="bg-white dark:bg-slate-900 border-b border-[#ECE8DF] dark:border-slate-800 px-4 lg:px-6 min-h-[64px] py-2 flex flex-wrap items-center justify-between gap-3 sticky top-0 z-30 shrink-0 transition-colors">
      {/* Izquierda: Menú móvil + Selector de Almacén Activo */}
      <div className="flex items-center gap-3 flex-1 min-w-0">
        <button
          type="button"
          onClick={onMenuClick}
          aria-label="Abrir menú de navegación"
          className="lg:hidden min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-btn border border-[#DCD6C9] dark:border-slate-700 text-[#155B34] dark:text-emerald-400 hover:bg-[#F4F1EA] dark:hover:bg-slate-800"
        >
          <Menu className="w-5 h-5" aria-hidden="true" />
        </button>

        {/* Selector de almacén completamente interactivo */}
        <label className="relative flex items-center gap-2.5 bg-[#F4F1EA] dark:bg-slate-800 border border-[#DCD6C9] dark:border-slate-700 hover:border-[#1B7A43] dark:hover:border-emerald-500 rounded-btn px-3 py-1.5 min-h-[44px] w-full sm:w-auto sm:min-w-[280px] max-w-md cursor-pointer transition-colors focus-within:ring-2 focus-within:ring-[#1B7A43]/30 focus-within:border-[#1B7A43]">
          <Warehouse className="w-4 h-4 text-[#155B34] dark:text-emerald-400 shrink-0 pointer-events-none" aria-hidden="true" />
          <div className="flex flex-col flex-1 min-w-0">
            <span className="text-[10px] uppercase font-bold text-[#5A6B62] dark:text-slate-400 tracking-wider leading-none mb-0.5 pointer-events-none">
              Almacén activo
            </span>
            <select
              aria-label="Almacén activo de trabajo"
              value={almacenActivo?.id || ''}
              onChange={(e) => {
                const sel = almacenes.find((a) => a.id === e.target.value);
                if (sel) setAlmacenActivo(sel);
              }}
              className="bg-transparent text-xs sm:text-[13px] font-bold text-[#0F291E] dark:text-slate-100 focus:outline-none cursor-pointer pr-6 appearance-none w-full truncate"
            >
              {almacenes.map((a) => (
                <option key={a.id} value={a.id}>
                  [{a.codigo}] {a.nombre} {a.tipo === 'ZONA' ? '(Zona)' : ''}
                </option>
              ))}
            </select>
          </div>
          <ChevronDown
            className="w-4 h-4 text-[#374151] dark:text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
        </label>
      </div>

      {/* Derecha: Tema, Ayuda, Perfil/Contraseña y Cierre de Sesión */}
      <div className="flex items-center gap-2 shrink-0">
        <ThemeToggle />

        {onOpenHelp && (
          <button
            type="button"
            onClick={onOpenHelp}
            aria-label="Centro de ayuda"
            title="Centro de ayuda"
            className="min-h-[40px] px-3 py-2 rounded-btn border border-[#DCD6C9] dark:border-slate-700 bg-[#F4F1EA] dark:bg-slate-800 hover:bg-[#ECE8DF] dark:hover:bg-slate-700 text-xs font-semibold text-[#0F291E] dark:text-slate-100 inline-flex items-center gap-1.5 transition-colors"
          >
            <HelpCircle className="w-4 h-4 text-[#155B34] dark:text-emerald-400" aria-hidden="true" />
            <span className="hidden md:inline">Ayuda</span>
          </button>
        )}

        <button
          type="button"
          onClick={onOpenProfile}
          aria-label="Mi perfil y cambiar contraseña"
          title="Mi perfil y cambiar contraseña"
          className="min-h-[40px] px-3 py-1.5 rounded-btn border border-[#DCD6C9] dark:border-slate-700 bg-[#F4F1EA] dark:bg-slate-800 hover:bg-[#ECE8DF] dark:hover:bg-slate-700 flex items-center gap-2.5 text-left transition-colors"
        >
          <div className="w-7 h-7 rounded-full bg-[#E6F4EC] border border-[#BBE3CB] dark:border-emerald-800 dark:bg-emerald-950/80 text-[#166534] dark:text-emerald-400 flex items-center justify-center shrink-0">
            <User className="w-4 h-4" aria-hidden="true" />
          </div>
          <div className="hidden sm:block min-w-0">
            <span className="text-xs font-bold text-[#0F291E] dark:text-slate-100 block leading-tight truncate max-w-[160px]">
              {usuario?.nombre_completo || usuario?.username}
            </span>
            <span className="text-[11px] font-medium text-[#5A6B62] dark:text-slate-400 block leading-tight">
              {rolLabel}
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={logout}
          aria-label="Cerrar sesión"
          title="Cerrar sesión"
          className="min-w-[40px] min-h-[40px] px-3 py-2 rounded-btn border border-[#DCD6C9] dark:border-slate-700 text-[#374151] dark:text-slate-300 hover:text-[#B91C1C] dark:hover:text-red-300 hover:bg-[#FEF2F2] dark:hover:bg-red-950/50 hover:border-[#FECACA] dark:hover:border-red-800 inline-flex items-center justify-center gap-1.5 text-xs font-semibold transition-colors"
        >
          <LogOut className="w-4 h-4" aria-hidden="true" />
          <span className="hidden xl:inline">Salir</span>
        </button>
      </div>
    </header>
  );
};
