import React from 'react';
import { CheckCircle2, Info, AlertTriangle, XCircle, X } from 'lucide-react';

export type AlertVariant = 'success' | 'info' | 'warning' | 'danger';

export interface AlertProps {
  variant?: AlertVariant;
  title?: string;
  children: React.ReactNode;
  action?: React.ReactNode;
  onClose?: () => void;
  className?: string;
}

const ALERT_STYLES: Record<AlertVariant, { wrapper: string; icon: React.ReactNode }> = {
  success: {
    wrapper: 'bg-[#E6F4EC] dark:bg-emerald-950/60 border-[#BBE3CB] dark:border-emerald-800 text-[#0F291E] dark:text-emerald-200',
    icon: <CheckCircle2 className="w-5 h-5 text-[#166534] dark:text-emerald-400 shrink-0" aria-hidden="true" />,
  },
  info: {
    wrapper: 'bg-[#E0F2FE] dark:bg-blue-950/60 border-[#BAE6FD] dark:border-blue-800 text-[#0F291E] dark:text-blue-200',
    icon: <Info className="w-5 h-5 text-[#0284C7] dark:text-blue-400 shrink-0" aria-hidden="true" />,
  },
  warning: {
    wrapper: 'bg-[#FFFBEB] dark:bg-amber-950/60 border-[#FDE68A] dark:border-amber-800 text-[#78350F] dark:text-amber-200',
    icon: <AlertTriangle className="w-5 h-5 text-[#D97706] dark:text-amber-400 shrink-0" aria-hidden="true" />,
  },
  danger: {
    wrapper: 'bg-[#FEF2F2] dark:bg-red-950/60 border-[#FECACA] dark:border-red-800 text-[#B91C1C] dark:text-red-200',
    icon: <XCircle className="w-5 h-5 text-[#DC2626] dark:text-red-400 shrink-0" aria-hidden="true" />,
  },
};

export const Alert: React.FC<AlertProps> = ({
  variant = 'info',
  title,
  children,
  action,
  onClose,
  className = '',
}) => {
  const styles = ALERT_STYLES[variant];
  const role = variant === 'danger' || variant === 'warning' ? 'alert' : 'status';

  return (
    <div
      role={role}
      className={`rounded-card border p-3.5 flex items-start justify-between gap-3 text-sm ${styles.wrapper} ${className}`}
    >
      <div className="flex items-start gap-2.5 min-w-0">
        {styles.icon}
        <div className="min-w-0 space-y-0.5">
          {title && <p className="font-bold leading-snug">{title}</p>}
          <div className="text-[13px] leading-relaxed">{children}</div>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {action}
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar aviso"
            className="p-1 rounded-btn hover:bg-black/5 transition-colors"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );
};
