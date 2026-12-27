import React from 'react';
import { Loader2 } from 'lucide-react';
import type { ButtonSize, ButtonVariant } from './Button';

export interface IconButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  'aria-label': string;
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  icon: React.ReactNode;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary: 'bg-[#166534] hover:bg-[#14532D] text-white',
  secondary: 'bg-[#F1F5F9] hover:bg-[#E2E8F0] text-[#0F172A] border border-[#E2E8F0]',
  outline: 'bg-white hover:bg-[#F8FAFC] text-[#475569] border border-[#E2E8F0]',
  ghost: 'bg-transparent hover:bg-[#F1F5F9] text-[#475569]',
  danger: 'bg-[#FEE2E2] hover:bg-[#FECACA] text-[#B91C1C]',
  warning: 'bg-[#FEF3C7] hover:bg-[#FDE68A] text-[#A16207]',
  success: 'bg-[#DCFCE7] hover:bg-[#BBF7D0] text-[#15803D]',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'w-9 h-9',
  md: 'w-10 h-10',
  lg: 'w-11 h-11',
};

export const IconButton = React.forwardRef<HTMLButtonElement, IconButtonProps>(
  (
    {
      variant = 'ghost',
      size = 'md',
      loading = false,
      icon,
      disabled,
      className = '',
      type = 'button',
      ...rest
    },
    ref,
  ) => {
    return (
      <button
        ref={ref}
        type={type}
        disabled={Boolean(disabled || loading)}
        className={`inline-flex items-center justify-center rounded-btn transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#166534] focus-visible:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${className}`}
        {...rest}
      >
        {loading ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : icon}
      </button>
    );
  },
);

IconButton.displayName = 'IconButton';
