import React from 'react';
import { Loader2 } from 'lucide-react';

export interface LoadingStateProps {
  label?: string;
  className?: string;
}

export const LoadingState: React.FC<LoadingStateProps> = ({
  label = 'Cargando información...',
  className = '',
}) => {
  return (
    <div
      role="status"
      aria-live="polite"
      className={`py-10 px-4 flex flex-col items-center justify-center gap-2.5 text-sm text-[#475569] ${className}`}
    >
      <Loader2 className="w-6 h-6 animate-spin text-[#166534]" aria-hidden="true" />
      <span className="text-xs font-medium">{label}</span>
    </div>
  );
};
