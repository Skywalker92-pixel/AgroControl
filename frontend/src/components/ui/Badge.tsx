import React from 'react';
import {
  CheckCircle2,
  XCircle,
  Clock,
  AlertTriangle,
  Loader2,
  WifiOff,
  Check,
  Eye,
  MinusCircle,
} from 'lucide-react';

export type BadgeStatus =
  | 'activo'
  | 'inactivo'
  | 'pendiente'
  | 'aprobado'
  | 'rechazado'
  | 'disponible'
  | 'agotado'
  | 'stock_bajo'
  | 'observado'
  | 'procesando'
  | 'sincronizado'
  | 'sin_conexion'
  | 'conciliado'
  | 'discrepancia';

const STATUS_CONFIG: Record<
  BadgeStatus,
  { label: string; classes: string; icon: React.ReactNode }
> = {
  activo: {
    label: 'Activo',
    classes: 'bg-[#E6F4EC] text-[#166534] border-[#BBE3CB]',
    icon: <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />,
  },
  inactivo: {
    label: 'Inactivo',
    classes: 'bg-[#F4F1EA] text-[#374151] border-[#DCD6C9]',
    icon: <MinusCircle className="w-3.5 h-3.5" aria-hidden="true" />,
  },
  pendiente: {
    label: 'Pendiente',
    classes: 'bg-[#FFFBEB] text-[#D97706] border-[#FDE68A]',
    icon: <Clock className="w-3.5 h-3.5" aria-hidden="true" />,
  },
  aprobado: {
    label: 'Aprobado',
    classes: 'bg-[#E6F4EC] text-[#166534] border-[#BBE3CB]',
    icon: <Check className="w-3.5 h-3.5" aria-hidden="true" />,
  },
  rechazado: {
    label: 'Rechazado',
    classes: 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]',
    icon: <XCircle className="w-3.5 h-3.5" aria-hidden="true" />,
  },
  disponible: {
    label: 'Disponible',
    classes: 'bg-[#E6F4EC] text-[#166534] border-[#BBE3CB]',
    icon: <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />,
  },
  agotado: {
    label: 'Agotado',
    classes: 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]',
    icon: <XCircle className="w-3.5 h-3.5" aria-hidden="true" />,
  },
  stock_bajo: {
    label: 'Stock bajo',
    classes: 'bg-[#FFFBEB] text-[#D97706] border-[#FDE68A]',
    icon: <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />,
  },
  observado: {
    label: 'Observado',
    classes: 'bg-[#FFEDD5] text-[#C2410C] border-[#FED7AA]',
    icon: <Eye className="w-3.5 h-3.5" aria-hidden="true" />,
  },
  procesando: {
    label: 'Procesando',
    classes: 'bg-[#E0F2FE] text-[#0284C7] border-[#BAE6FD]',
    icon: <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />,
  },
  sincronizado: {
    label: 'Sincronizado',
    classes: 'bg-[#E6F4EC] text-[#166534] border-[#BBE3CB]',
    icon: <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />,
  },
  sin_conexion: {
    label: 'Sin conexión',
    classes: 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]',
    icon: <WifiOff className="w-3.5 h-3.5" aria-hidden="true" />,
  },
  conciliado: {
    label: 'Conciliado',
    classes: 'bg-[#E6F4EC] text-[#166534] border-[#BBE3CB]',
    icon: <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />,
  },
  discrepancia: {
    label: 'Discrepancia',
    classes: 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]',
    icon: <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />,
  },
};

export interface BadgeProps {
  status?: BadgeStatus;
  tone?: 'neutral' | 'primary' | 'success' | 'info' | 'warning' | 'danger' | 'transfer' | 'adjustment';
  icon?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
}

const TONE_CLASSES: Record<NonNullable<BadgeProps['tone']>, string> = {
  neutral: 'bg-[#F4F1EA] text-[#374151] border-[#DCD6C9]',
  primary: 'bg-[#E6F4EC] text-[#166534] border-[#BBE3CB]',
  success: 'bg-[#E6F4EC] text-[#166534] border-[#BBE3CB]',
  info: 'bg-[#E0F2FE] text-[#0284C7] border-[#BAE6FD]',
  warning: 'bg-[#FFFBEB] text-[#D97706] border-[#FDE68A]',
  danger: 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]',
  transfer: 'bg-[#EDE9FE] text-[#6D28D9] border-[#DDD6FE]',
  adjustment: 'bg-[#FFEDD5] text-[#C2410C] border-[#FED7AA]',
};

export const Badge: React.FC<BadgeProps> = ({
  status,
  tone = 'neutral',
  icon,
  children,
  className = '',
}) => {
  const cfg = status ? STATUS_CONFIG[status] : null;
  const classes = cfg ? cfg.classes : TONE_CLASSES[tone];
  const resolvedIcon = icon ?? cfg?.icon;
  const content = children ?? cfg?.label;

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-xs font-semibold whitespace-nowrap ${classes} ${className}`}
    >
      {resolvedIcon}
      <span>{content}</span>
    </span>
  );
};
