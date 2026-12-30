import React from 'react';

export interface CardProps {
  children: React.ReactNode;
  className?: string;
  padding?: 'none' | 'sm' | 'md' | 'lg';
}

const PADDING_MAP = {
  none: '',
  sm: 'p-4',
  md: 'p-5',
  lg: 'p-6',
};

export const Card: React.FC<CardProps> = ({
  children,
  className = '',
  padding = 'md',
}) => {
  return (
    <div
      className={`bg-white dark:bg-slate-900 rounded-card border border-[#ECE8DF] dark:border-slate-800 shadow-[var(--shadow-card)] ${PADDING_MAP[padding]} ${className}`}
    >
      {children}
    </div>
  );
};
