import React from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, Home } from 'lucide-react';

export interface BreadcrumbItem {
  label: string;
  to?: string;
}

export interface BreadcrumbsProps {
  items: BreadcrumbItem[];
  className?: string;
}

export const Breadcrumbs: React.FC<BreadcrumbsProps> = ({ items, className = '' }) => {
  if (items.length === 0) return null;

  return (
    <nav aria-label="Ruta de navegación" className={`flex items-center flex-wrap gap-1.5 text-xs text-[#64748B] ${className}`}>
      <Link
        to="/"
        className="inline-flex items-center gap-1 hover:text-[#166534] transition-colors font-medium"
      >
        <Home className="w-3.5 h-3.5" aria-hidden="true" />
        <span>Inicio</span>
      </Link>
      {items.map((item, idx) => {
        const isLast = idx === items.length - 1;
        return (
          <React.Fragment key={`${item.label}-${idx}`}>
            <ChevronRight className="w-3.5 h-3.5 text-[#94A3B8] shrink-0" aria-hidden="true" />
            {item.to && !isLast ? (
              <Link
                to={item.to}
                className="hover:text-[#166534] transition-colors font-medium"
              >
                {item.label}
              </Link>
            ) : (
              <span
                aria-current={isLast ? 'page' : undefined}
                className={isLast ? 'font-semibold text-[#0F172A]' : ''}
              >
                {item.label}
              </span>
            )}
          </React.Fragment>
        );
      })}
    </nav>
  );
};
