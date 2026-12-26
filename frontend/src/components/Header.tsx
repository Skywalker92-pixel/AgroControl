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
    <header className="bg-white border-b border-[#E2E8F0] px-4 lg:px-6 min-h-[64px] py-2 flex flex-wrap items-center justify-between gap-3 sticky top-0 z-30 shrink-0">
      {/* Izquierda: Menú móvil + Selector de Almacén Activo */}
      <div className="flex items-center gap-3 flex-1 min-w-0">
        <button
          type="button"
          onClick={onMenuClick}
          aria-label="Abrir menú de navegación"
          className="lg:hidden min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-btn border border-[#E2E8F0] text-[#166534] hover:bg-[#F8FAFC]"
        >
          <Menu className="w-5 h-5" aria-hidden="true" />
        </button>

        {/* Selector de almacén completamente interactivo */}
        <label className="relative flex items-center gap-2.5 bg-[#F8FAFC] border border-[#CBD5E1] hover:border-[#166534] rounded-btn px-3 py-1.5 min-h-[44px] w-full sm:w-auto sm:min-w-[280px] max-w-md cursor-pointer transition-colors focus-within:ring-2 focus-within:ring-[#166534]/30 focus-within:border-[#166534]">
          <Warehouse className="w-4 h-4 text-[#166534] shrink-0 pointer-events-none" aria-hidden="true" />
          <div className="flex flex-col flex-1 min-w-0">
            <span className="text-[10px] uppercase font-bold text-[#64748B] tracking-wider leading-none mb-0.5 pointer-events-none">
              Almacén activo
            </span>
            <select
              aria-label="Almacén activo de trabajo"
              value={almacenActivo?.id || ''}
              onChange={(e) => {
                const sel = almacenes.find((a) => a.id === e.target.value);
                if (sel) setAlmacenActivo(sel);
              }}
              className="bg-transparent text-xs sm:text-[13px] font-bold text-[#0F172A] focus:outline-none cursor-pointer pr-6 appearance-none w-full truncate"
            >
              {almacenes.map((a) => (
                <option key={a.id} value={a.id}>
                  [{a.codigo}] {a.nombre} {a.tipo === 'ZONA' ? '(Zona)' : ''}
                </option>
              ))}
            </select>
          </div>
          <ChevronDown
            className="w-4 h-4 text-[#475569] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
        </label>
      </div>

      {/* Derecha: Ayuda, Perfil/Contraseña y Cierre de Sesión */}
      <div className="flex items-center gap-2 shrink-0">
        {onOpenHelp && (
          <button
            type="button"
            onClick={onOpenHelp}
            aria-label="Centro de ayuda"
            title="Centro de ayuda"
            className="min-h-[40px] px-3 py-2 rounded-btn border border-[#E2E8F0] bg-[#F8FAFC] hover:bg-[#F1F5F9] text-xs font-semibold text-[#0F172A] inline-flex items-center gap-1.5 transition-colors"
          >
            <HelpCircle className="w-4 h-4 text-[#166534]" aria-hidden="true" />
            <span className="hidden md:inline">Ayuda</span>
          </button>
        )}

        <button
          type="button"
          onClick={onOpenProfile}
          aria-label="Mi perfil y cambiar contraseña"
          title="Mi perfil y cambiar contraseña"
          className="min-h-[40px] px-3 py-1.5 rounded-btn border border-[#E2E8F0] bg-[#F8FAFC] hover:bg-[#F1F5F9] flex items-center gap-2.5 text-left transition-colors"
        >
          <div className="w-7 h-7 rounded-full bg-[#DCFCE7] text-[#166534] flex items-center justify-center shrink-0">
            <User className="w-4 h-4" aria-hidden="true" />
          </div>
          <div className="hidden sm:block min-w-0">
            <span className="text-xs font-bold text-[#0F172A] block leading-tight truncate max-w-[160px]">
              {usuario?.nombre_completo || usuario?.username}
            </span>
            <span className="text-[11px] font-medium text-[#64748B] block leading-tight">
              {rolLabel}
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={logout}
          aria-label="Cerrar sesión"
          title="Cerrar sesión"
          className="min-w-[40px] min-h-[40px] px-3 py-2 rounded-btn border border-[#E2E8F0] text-[#475569] hover:text-[#B91C1C] hover:bg-[#FEE2E2] hover:border-[#FCA5A5] inline-flex items-center justify-center gap-1.5 text-xs font-semibold transition-colors"
        >
          <LogOut className="w-4 h-4" aria-hidden="true" />
          <span className="hidden xl:inline">Salir</span>
        </button>
      </div>
    </header>
  );
};
