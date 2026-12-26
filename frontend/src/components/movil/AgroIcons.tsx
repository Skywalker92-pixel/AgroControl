import React from 'react';

interface IconProps {
  className?: string;
}

const baseProps = {
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.8,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
};

/** ALMACÉN (silo + granero) — Mi Carga / Almacén */
export const AgroAlmacenIcon: React.FC<IconProps> = ({ className = 'w-5 h-5' }) => (
  <svg {...baseProps} className={className} aria-hidden="true">
    <path d="M4 20V9a3 3 0 0 1 6 0v11" />
    <path d="M4 13h6" />
    <path d="M4 16.5h6" />
    <path d="M10 12l5-3.5L20 12v8H10" />
    <path d="M13 20v-4.5h4V20" />
    <path d="M2.5 20h19" />
  </svg>
);

/** AGRÓNOMO (lista + agricultor con sombrero) — Clientes / Socios */
export const AgroAgronomoIcon: React.FC<IconProps> = ({ className = 'w-5 h-5' }) => (
  <svg {...baseProps} className={className} aria-hidden="true">
    <rect x="3" y="4" width="11" height="15" rx="2" />
    <path d="M6.5 8.5h4" />
    <path d="M6.5 12h3" />
    <path d="M6.5 15.5h2" />
    <path d="M14 11.5h6.5" />
    <path d="M15.5 11.5a2 2 0 0 1 3.5 0" />
    <circle cx="17.25" cy="14" r="1.8" />
    <path d="M14 20a3.5 3.5 0 0 1 6.5 0" />
  </svg>
);

/** FINANZAS (moneda $ con brote de hojas) — Dinero Recaudado / Ventas */
export const AgroFinanzasIcon: React.FC<IconProps> = ({ className = 'w-5 h-5' }) => (
  <svg {...baseProps} className={className} aria-hidden="true">
    <circle cx="12" cy="15.5" r="5.5" />
    <path d="M12 12.8v5.4" />
    <path d="M13.6 14c-.3-.5-.9-.8-1.6-.8-.9 0-1.6.4-1.6 1.1 0 .7.7 1 1.6 1.2.9.2 1.6.5 1.6 1.2 0 .7-.7 1.2-1.6 1.2-.8 0-1.4-.3-1.7-.9" />
    <path d="M12 10V7.5" />
    <path d="M12 8.5C12 5.5 9.5 3.5 6.5 4c0 3 2 4.8 5.5 4.5Z" />
    <path d="M12 8.5C12 5.5 14.5 3.5 17.5 4c0 3-2 4.8-5.5 4.5Z" />
  </svg>
);

/** CALENDARIO CON BROTE — Cierre de Jornada */
export const AgroCalendarioIcon: React.FC<IconProps> = ({ className = 'w-5 h-5' }) => (
  <svg {...baseProps} className={className} aria-hidden="true">
    <rect x="3" y="4.5" width="18" height="16.5" rx="2.5" />
    <path d="M8 2.5v3.5" />
    <path d="M16 2.5v3.5" />
    <path d="M3 9.5h18" />
    <path d="M7.5 13.5h.01M11 13.5h.01M7.5 17h.01M11 17h.01" />
    <path d="M16.5 18.5v-3.5" />
    <path d="M16.5 16c0-1.8-1.4-2.8-2.8-2.5 0 1.6 1.1 2.5 2.8 2.5Z" />
    <path d="M16.5 16c0-1.8 1.4-2.8 2.8-2.5 0 1.6-1.1 2.5-2.8 2.5Z" />
  </svg>
);

/** SENSORES IoT (terminal con señal inalámbrica + brote) — Sincronización */
export const AgroSensoresIcon: React.FC<IconProps> = ({ className = 'w-5 h-5' }) => (
  <svg {...baseProps} className={className} aria-hidden="true">
    <rect x="5" y="7" width="6.5" height="7.5" rx="1.5" />
    <path d="M8.25 14.5V20" />
    <path d="M7.5 10h1.5" />
    <path d="M10.5 4.5a4.5 4.5 0 0 1 4 4" />
    <path d="M10.5 2.2a7 7 0 0 1 6.3 6.3" />
    <path d="M17.5 20v-4.5" />
    <path d="M17.5 16.5c0-1.8-1.6-2.8-3-2.5 0 1.6 1.2 2.5 3 2.5Z" />
    <path d="M17.5 16.5c0-1.8 1.6-2.8 3-2.5 0 1.6-1.2 2.5-3 2.5Z" />
    <path d="M3 20h18" />
  </svg>
);

/** CULTIVOS (brote sobre suelo) — Productos / Agroinsumos */
export const AgroCultivosIcon: React.FC<IconProps> = ({ className = 'w-5 h-5' }) => (
  <svg {...baseProps} className={className} aria-hidden="true">
    <path d="M12 19V9" />
    <path d="M12 12C12 7.5 8.5 4.5 4.5 5.5c0 4 3 6.5 7.5 6.5Z" />
    <path d="M12 11C12 6.5 15.5 3.5 19.5 4.5c0 4-3 6.5-7.5 6.5Z" />
    <path d="M6 19.5c2-1.5 10-1.5 12 0" />
  </svg>
);

/** PLAGAS (escudo con hoja y lupa) — Fitosanitarios / Control */
export const AgroPlagasIcon: React.FC<IconProps> = ({ className = 'w-5 h-5' }) => (
  <svg {...baseProps} className={className} aria-hidden="true">
    <path d="M12 3l7 3v5.5c0 4.2-2.8 7.5-7 9-4.2-1.5-7-4.8-7-9V6l7-3Z" />
    <circle cx="13.5" cy="13" r="2.8" />
    <path d="M15.6 15.1L18 17.5" />
    <path d="M9.5 11.5c0-2 1.8-3.5 3.5-3.5" />
  </svg>
);
