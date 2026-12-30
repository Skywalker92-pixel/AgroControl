import React from 'react';
import { Loader2 } from 'lucide-react';

export type ButtonVariant =
  | 'primary'
  | 'secondary'
  | 'outline'
  | 'ghost'
  | 'danger'
  | 'warning'
  | 'success';

export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  loadingText?: string;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-[#1B7A43] hover:bg-[#145E33] active:bg-[#0E3F24] text-white border border-transparent shadow-sm',
  secondary:
    'bg-[#F4F1EA] dark:bg-slate-800 hover:bg-[#ECE8DF] dark:hover:bg-slate-700 active:bg-[#DCD6C9] text-[#0F291E] dark:text-slate-100 border border-[#DCD6C9] dark:border-slate-700',
  outline:
    'bg-white dark:bg-slate-900 hover:bg-[#F4F1EA] dark:hover:bg-slate-800 active:bg-[#ECE8DF] text-[#0F291E] dark:text-slate-100 border border-[#DCD6C9] dark:border-slate-700',
  ghost:
    'bg-transparent hover:bg-[#F4F1EA] dark:hover:bg-slate-800 active:bg-[#ECE8DF] text-[#374151] dark:text-slate-300 border border-transparent',
  danger:
    'bg-[#DC2626] hover:bg-[#B91C1C] active:bg-[#991B1B] text-white border border-transparent shadow-sm',
  warning:
    'bg-[#D97706] hover:bg-[#B45309] active:bg-[#92400E] text-white border border-transparent shadow-sm',
  success:
    'bg-[#166534] hover:bg-[#145E33] active:bg-[#0E3F24] text-white border border-transparent shadow-sm',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'min-h-[36px] px-3 py-1.5 text-xs gap-1.5',
  md: 'min-h-[40px] px-4 py-2 text-sm gap-2',
  lg: 'min-h-[44px] px-5 py-2.5 text-sm gap-2',
};

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      variant = 'primary',
      size = 'md',
      loading = false,
      loadingText,
      leftIcon,
      rightIcon,
      disabled,
      className = '',
      type = 'button',
      children,
      ...rest
    },
    ref,
  ) => {
    const isDisabled = Boolean(disabled || loading);

    return (
      <button
        ref={ref}
        type={type}
        disabled={isDisabled}
        aria-busy={loading || undefined}
        className={`inline-flex items-center justify-center rounded-btn font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#166534] focus-visible:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${className}`}
        {...rest}
      >
        {loading ? (
          <>
            <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
            <span>{loadingText || children}</span>
          </>
        ) : (
          <>
            {leftIcon && <span className="inline-flex shrink-0" aria-hidden="true">{leftIcon}</span>}
            <span>{children}</span>
            {rightIcon && <span className="inline-flex shrink-0" aria-hidden="true">{rightIcon}</span>}
          </>
        )}
      </button>
    );
  },
);

Button.displayName = 'Button';
