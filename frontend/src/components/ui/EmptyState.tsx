import React from 'react';
import { Inbox } from 'lucide-react';

export interface EmptyStateProps {
  title: string;
  description?: string;
  icon?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  title,
  description,
  icon,
  action,
  className = '',
}) => {
  return (
    <div
      className={`rounded-card border border-dashed border-[#CBD5E1] bg-[#F8FAFC] px-6 py-10 text-center flex flex-col items-center justify-center gap-3 ${className}`}
    >
      <div className="w-12 h-12 rounded-full bg-white border border-[#E2E8F0] flex items-center justify-center text-[#64748B] shadow-sm">
        {icon || <Inbox className="w-6 h-6" aria-hidden="true" />}
      </div>
      <div className="max-w-md space-y-1">
        <p className="text-sm font-bold text-[#0F172A]">{title}</p>
        {description && <p className="text-xs text-[#475569] leading-relaxed">{description}</p>}
      </div>
      {action && <div className="pt-1">{action}</div>}
    </div>
  );
};
