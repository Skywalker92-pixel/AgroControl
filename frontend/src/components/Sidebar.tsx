import React from 'react';
import { NavLink } from 'react-router-dom';
import {
  LayoutDashboard,
  Boxes,
  Layers,
  ArrowLeftRight,
  ClipboardList,
  Users,
  ShieldCheck,
  Sprout,
  FileText,
  Truck,
  Smartphone,
  ShieldAlert,
  FileSearch,
  Building2,
  Warehouse,
  Wallet,
  PanelLeftClose,
  PanelLeftOpen,
  X,
} from 'lucide-react';
import { useAuthStore } from '../store/authStore';
import type { RolUsuario } from '../types';

interface NavGroup {
  titulo: string;
  items: Array<{
    to: string;
    label: string;
    icon: React.FC<{ className?: string }>;
    roles: RolUsuario[];
  }>;
}

const NAV_GROUPS: NavGroup[] = [
  {
    titulo: 'Inicio',
    items: [
      {
        to: '/',
        label: 'Panel Principal',
        icon: LayoutDashboard,
        roles: [
          'ADMINISTRADOR_PROPIETARIO',
          'ADMINISTRADOR_SECUNDARIO',
          'OPERADOR_ALMACEN',
          'VENDEDOR',
        ],
      },
    ],
  },
  {
    titulo: 'Inventario',
    items: [
      {
        to: '/catalogo',
        label: 'Catálogo & Precios',
        icon: Boxes,
        roles: [
          'ADMINISTRADOR_PROPIETARIO',
          'ADMINISTRADOR_SECUNDARIO',
          'OPERADOR_ALMACEN',
          'VENDEDOR',
        ],
      },
      {
        to: '/stock',
        label: 'Stock & Kárdex',
        icon: Layers,
        roles: [
          'ADMINISTRADOR_PROPIETARIO',
          'ADMINISTRADOR_SECUNDARIO',
          'OPERADOR_ALMACEN',
          'VENDEDOR',
        ],
      },
      {
        to: '/movimientos',
        label: 'Movimientos',
        icon: ArrowLeftRight,
        roles: [
          'ADMINISTRADOR_PROPIETARIO',
          'ADMINISTRADOR_SECUNDARIO',
          'OPERADOR_ALMACEN',
        ],
      },
      {
        to: '/almacenes',
        label: 'Almacenes y Zonas',
        icon: Warehouse,
        roles: [
          'ADMINISTRADOR_PROPIETARIO',
          'ADMINISTRADOR_SECUNDARIO',
          'OPERADOR_ALMACEN',
        ],
      },
    ],
  },
  {
    titulo: 'Ventas',
    items: [
      {
        to: '/despacho',
        label: 'Pedidos & Despacho',
        icon: ClipboardList,
        roles: [
          'ADMINISTRADOR_PROPIETARIO',
          'ADMINISTRADOR_SECUNDARIO',
          'OPERADOR_ALMACEN',
          'VENDEDOR',
        ],
      },
      {
        to: '/clientes',
        label: 'Clientes',
        icon: Users,
        roles: [
          'ADMINISTRADOR_PROPIETARIO',
          'ADMINISTRADOR_SECUNDARIO',
          'OPERADOR_ALMACEN',
          'VENDEDOR',
        ],
      },
      {
        to: '/creditos',
        label: 'Cuentas por Cobrar',
        icon: Wallet,
        roles: [
          'ADMINISTRADOR_PROPIETARIO',
          'ADMINISTRADOR_SECUNDARIO',
          'OPERADOR_ALMACEN',
        ],
      },
    ],
  },
  {
    titulo: 'Distribución',
    items: [
      {
        to: '/distribucion',
        label: 'Distribución y Rutas',
        icon: Truck,
        roles: [
          'ADMINISTRADOR_PROPIETARIO',
          'ADMINISTRADOR_SECUNDARIO',
          'OPERADOR_ALMACEN',
          'VENDEDOR',
        ],
      },
    ],
  },
  {
    titulo: 'Reportes',
    items: [
      {
        to: '/reportes',
        label: 'Reportes & Conciliación',
        icon: FileText,
        roles: [
          'ADMINISTRADOR_PROPIETARIO',
          'ADMINISTRADOR_SECUNDARIO',
          'OPERADOR_ALMACEN',
          'VENDEDOR',
        ],
      },
    ],
  },
  {
    titulo: 'Operaciones Móviles',
    items: [
      {
        to: '/dispositivos',
        label: 'Terminales Móviles',
        icon: Smartphone,
        roles: ['ADMINISTRADOR_PROPIETARIO', 'ADMINISTRADOR_SECUNDARIO'],
      },
      {
        to: '/operaciones-observadas',
        label: 'Operaciones Observadas',
        icon: ShieldAlert,
        roles: [
          'ADMINISTRADOR_PROPIETARIO',
          'ADMINISTRADOR_SECUNDARIO',
          'OPERADOR_ALMACEN',
        ],
      },
    ],
  },
  {
    titulo: 'Administración',
    items: [
      {
        to: '/usuarios',
        label: 'Gestión de Usuarios',
        icon: ShieldCheck,
        roles: ['ADMINISTRADOR_PROPIETARIO', 'ADMINISTRADOR_SECUNDARIO'],
      },
      {
        to: '/auditoria',
        label: 'Auditoría',
        icon: FileSearch,
        roles: ['ADMINISTRADOR_PROPIETARIO', 'ADMINISTRADOR_SECUNDARIO'],
      },
      {
        to: '/configuracion',
        label: 'Configuración Empresa',
        icon: Building2,
        roles: ['ADMINISTRADOR_PROPIETARIO', 'ADMINISTRADOR_SECUNDARIO'],
      },
    ],
  },
];

export interface SidebarProps {
  onClose?: () => void;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  onClose,
  collapsed = false,
  onToggleCollapse,
}) => {
  const { usuario } = useAuthStore();

  return (
    <aside
      aria-label="Menú principal"
      className={`${
        collapsed ? 'w-[76px]' : 'w-[264px]'
      } bg-gradient-to-b from-[#0E3F24] via-[#155B34] to-[#1D7544] dark:from-slate-900 dark:via-slate-900 dark:to-slate-900 text-[#CBE6D6] dark:text-slate-300 flex flex-col flex-shrink-0 h-full border-r border-[#0E3F24] dark:border-slate-800 shadow-[var(--shadow-header)] transition-all duration-200 relative z-20`}
    >
      {/* Cabecera de marca + controles */}
      <div
        className={`h-16 px-4 flex items-center ${
          collapsed ? 'justify-center' : 'justify-between'
        } border-b border-white/15 dark:border-slate-800 shrink-0`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-lg bg-white/15 border border-white/20 dark:bg-[#1B7A43] dark:border-transparent flex items-center justify-center text-white shrink-0 shadow-sm">
            <Sprout className="w-5 h-5" aria-hidden="true" />
          </div>
          {!collapsed && (
            <div className="min-w-0">
              <span className="font-bold text-white dark:text-slate-100 text-sm leading-none block truncate">
                AgroControl <span className="text-[#CBE6D6] dark:text-emerald-400">Pro</span>
              </span>
              <span className="text-[11px] text-[#CBE6D6] dark:text-slate-400 font-medium mt-0.5 block truncate">
                Gestión Comercial
              </span>
            </div>
          )}
        </div>

        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar menú lateral"
            className="lg:hidden p-2 rounded-btn text-[#CBE6D6] hover:text-white hover:bg-white/10 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        )}

        {onToggleCollapse && (
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label={collapsed ? 'Expandir menú lateral' : 'Contraer menú lateral'}
            title={collapsed ? 'Expandir menú' : 'Contraer menú'}
            className="hidden lg:inline-flex p-1.5 rounded-btn text-[#CBE6D6] hover:text-white hover:bg-white/10 dark:text-slate-400 dark:hover:text-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            {collapsed ? (
              <PanelLeftOpen className="w-4 h-4" aria-hidden="true" />
            ) : (
              <PanelLeftClose className="w-4 h-4" aria-hidden="true" />
            )}
          </button>
        )}
      </div>

      {/* Navegación agrupada con scroll independiente */}
      <nav className="flex-1 min-h-0 px-3 py-4 space-y-5 overflow-y-auto">
        {NAV_GROUPS.map((group) => {
          const visibleItems = group.items.filter(
            (item) => usuario?.rol && item.roles.includes(usuario.rol),
          );
          if (visibleItems.length === 0) return null;

          return (
            <div key={group.titulo} className="space-y-1">
              {!collapsed && (
                <p className="px-3 text-[11px] font-bold uppercase tracking-wider text-[#CBE6D6]/85 dark:text-slate-400">
                  {group.titulo}
                </p>
              )}
              {visibleItems.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.to === '/'}
                    onClick={onClose}
                    title={collapsed ? item.label : undefined}
                    className={({ isActive }) =>
                      `flex items-center ${
                        collapsed ? 'justify-center px-2' : 'gap-3 px-3'
                      } min-h-[40px] py-2 rounded-btn text-[13px] font-semibold transition-colors ${
                        isActive
                          ? 'bg-[#E6F4EC] text-[#166534] border border-[#BBE3CB] shadow-sm dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800/60'
                          : 'text-[#CBE6D6] hover:text-white hover:bg-white/10 dark:text-slate-300 dark:hover:text-slate-100 dark:hover:bg-slate-800'
                      }`
                    }
                  >
                    {({ isActive }) => (
                      <>
                        <Icon
                          className={`w-4 h-4 shrink-0 ${
                            isActive
                              ? 'text-[#166534] dark:text-emerald-400'
                              : 'text-[#CBE6D6] dark:text-slate-400'
                          }`}
                        />
                        {!collapsed && <span className="truncate">{item.label}</span>}
                      </>
                    )}
                  </NavLink>
                );
              })}
            </div>
          );
        })}
      </nav>

      {/* Acceso directo a App Móvil */}
      <div className="p-3 border-t border-white/15 dark:border-slate-800 shrink-0">
        <NavLink
          to="/movil"
          onClick={onClose}
          title={collapsed ? 'App Móvil Ruta (Offline)' : undefined}
          className={`flex items-center ${
            collapsed ? 'justify-center p-2' : 'gap-3 px-3 py-2.5'
          } rounded-card border border-white/20 dark:border-slate-700 bg-white/10 dark:bg-slate-800 hover:bg-white/15 hover:border-white/40 dark:hover:border-emerald-500 transition-colors`}
        >
          <div className="w-8 h-8 rounded-btn bg-[#1B7A43] border border-white/20 text-white flex items-center justify-center shrink-0">
            <Smartphone className="w-4 h-4" aria-hidden="true" />
          </div>
          {!collapsed && (
            <div className="min-w-0">
              <span className="block text-xs font-bold text-white dark:text-slate-100 truncate">
                App Móvil Ruta
              </span>
              <span className="block text-[11px] text-[#CBE6D6] dark:text-emerald-400 font-medium truncate">
                Modo sin conexión
              </span>
            </div>
          )}
        </NavLink>
      </div>
    </aside>
  );
};
