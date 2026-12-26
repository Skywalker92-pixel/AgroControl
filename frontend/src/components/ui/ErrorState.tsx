import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { Button } from './Button';

export interface ErrorStateProps {
  title?: string;
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
  className?: string;
}

export const ErrorState: React.FC<ErrorStateProps> = ({
  title = 'No se pudo cargar la información',
  message,
  onRetry,
  retryLabel = 'Reintentar',
  className = '',
}) => {
  return (
    <div
      role="alert"
      className={`rounded-card border border-[#FCA5A5] bg-[#FEE2E2]/60 px-6 py-8 text-center flex flex-col items-center justify-center gap-3 ${className}`}
    >
      <div className="w-11 h-11 rounded-full bg-white border border-[#FCA5A5] flex items-center justify-center text-[#B91C1C]">
        <AlertTriangle className="w-5 h-5" aria-hidden="true" />
      </div>
      <div className="max-w-md space-y-1">
        <p className="text-sm font-bold text-[#7F1D1D]">{title}</p>
        <p className="text-xs text-[#991B1B] leading-relaxed">{message}</p>
      </div>
      {onRetry && (
        <Button
          variant="outline"
          size="sm"
          onClick={onRetry}
          leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
        >
          {retryLabel}
        </Button>
      )}
    </div>
  );
};
