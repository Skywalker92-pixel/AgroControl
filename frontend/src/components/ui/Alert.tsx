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
    wrapper: 'bg-[#DCFCE7] border-[#86EFAC] text-[#14532D]',
    icon: <CheckCircle2 className="w-5 h-5 text-[#15803D] shrink-0" aria-hidden="true" />,
  },
  info: {
    wrapper: 'bg-[#DBEAFE] border-[#93C5FD] text-[#1E3A8A]',
    icon: <Info className="w-5 h-5 text-[#1D4ED8] shrink-0" aria-hidden="true" />,
  },
  warning: {
    wrapper: 'bg-[#FEF3C7] border-[#FCD34D] text-[#78350F]',
    icon: <AlertTriangle className="w-5 h-5 text-[#A16207] shrink-0" aria-hidden="true" />,
  },
  danger: {
    wrapper: 'bg-[#FEE2E2] border-[#FCA5A5] text-[#7F1D1D]',
    icon: <XCircle className="w-5 h-5 text-[#B91C1C] shrink-0" aria-hidden="true" />,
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
