import React from 'react';

export interface FormFieldProps {
  label: string;
  htmlFor?: string;
  required?: boolean;
  hint?: string;
  error?: string;
  tooltip?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}

export const FormField: React.FC<FormFieldProps> = ({
  label,
  htmlFor,
  required = false,
  hint,
  error,
  tooltip,
  children,
  className = '',
}) => {
  return (
    <div className={`space-y-1.5 ${className}`}>
      <div className="flex items-center gap-1.5">
        <label
          htmlFor={htmlFor}
          className="block text-xs sm:text-[13px] font-semibold text-[#0F172A]"
        >
          {label}
          {required && (
            <span className="text-[#B91C1C] ml-0.5" aria-hidden="true">
              *
            </span>
          )}
        </label>
        {tooltip}
      </div>

      {children}

      {error ? (
        <p role="alert" className="text-xs font-medium text-[#B91C1C]">
          {error}
        </p>
      ) : hint ? (
        <p className="text-[11px] text-[#64748B] leading-snug">{hint}</p>
      ) : null}
    </div>
  );
};
