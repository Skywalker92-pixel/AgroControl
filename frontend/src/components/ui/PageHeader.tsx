import React from 'react';
import { Breadcrumbs, type BreadcrumbItem } from './Breadcrumbs';

export interface PageHeaderProps {
  title: string;
  description?: string;
  icon?: React.ReactNode;
  breadcrumbs?: BreadcrumbItem[];
  actions?: React.ReactNode;
  className?: string;
}

export const PageHeader: React.FC<PageHeaderProps> = ({
  title,
  description,
  icon,
  breadcrumbs,
  actions,
  className = '',
}) => {
  return (
    <div className={`space-y-2 pb-4 border-b border-[#ECE8DF] dark:border-slate-800 ${className}`}>
      {breadcrumbs && breadcrumbs.length > 0 && <Breadcrumbs items={breadcrumbs} />}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-bold text-[#0F291E] dark:text-slate-100 flex items-center gap-2.5 leading-tight">
            {icon && <span className="text-[#155B34] dark:text-emerald-400 shrink-0" aria-hidden="true">{icon}</span>}
            <span>{title}</span>
          </h1>
          {description && (
            <p className="text-xs sm:text-sm text-[#374151] dark:text-slate-300 mt-1 leading-relaxed">
              {description}
            </p>
          )}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
      </div>
    </div>
  );
};
