import React from 'react';
import { Skeleton } from './Skeleton';
import { EmptyState } from './EmptyState';
import { ErrorState } from './ErrorState';

export interface DataTableColumn<T> {
  key: string;
  header: React.ReactNode;
  align?: 'left' | 'right' | 'center';
  stickyLeft?: boolean;
  render: (row: T) => React.ReactNode;
  className?: string;
}

export interface DataTableProps<T> {
  columns: DataTableColumn<T>[];
  data: T[];
  rowKey: (row: T, index: number) => string;
  isLoading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: React.ReactNode;
  mobileHint?: string;
  footer?: React.ReactNode;
}

export function DataTable<T>({
  columns,
  data,
  rowKey,
  isLoading = false,
  error = null,
  onRetry,
  emptyTitle = 'No hay registros disponibles',
  emptyDescription,
  emptyAction,
  mobileHint = 'Deslice horizontalmente para ver todas las columnas →',
  footer,
}: DataTableProps<T>) {
  if (error) {
    return <ErrorState message={error} onRetry={onRetry} />;
  }

  return (
    <div className="bg-white dark:bg-slate-900 rounded-card border border-[#ECE8DF] dark:border-slate-800 shadow-[var(--shadow-card)] overflow-hidden">
      {mobileHint && (
        <div className="px-4 py-2 bg-[#F4F1EA] dark:bg-slate-800 border-b border-[#ECE8DF] dark:border-slate-700 text-[11px] font-medium text-[#5A6B62] dark:text-slate-400 sm:hidden">
          {mobileHint}
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs sm:text-[13px]">
          <thead className="bg-[#F4F1EA] dark:bg-slate-800 text-[#374151] dark:text-slate-300 font-bold uppercase tracking-wider text-[11px] border-b border-[#ECE8DF] dark:border-slate-700">
            <tr>
              {columns.map((col) => (
                <th
                  key={col.key}
                  className={`px-4 py-3 whitespace-nowrap ${
                    col.align === 'right'
                      ? 'text-right'
                      : col.align === 'center'
                      ? 'text-center'
                      : 'text-left'
                  } ${col.stickyLeft ? 'sticky left-0 bg-[#F4F1EA] dark:bg-slate-800 z-10' : ''} ${col.className || ''}`}
                >
                  {col.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-[#ECE8DF] dark:divide-slate-800 text-[#0F291E] dark:text-slate-100">
            {isLoading ? (
              <tr>
                <td colSpan={columns.length} className="p-5">
                  <Skeleton rows={4} className="h-6 w-full" />
                </td>
              </tr>
            ) : data.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="p-4">
                  <EmptyState
                    title={emptyTitle}
                    description={emptyDescription}
                    action={emptyAction}
                  />
                </td>
              </tr>
            ) : (
              data.map((row, index) => (
                <tr key={rowKey(row, index)} className="hover:bg-[#F4F1EA]/70 dark:hover:bg-slate-800/60 transition-colors">
                  {columns.map((col) => (
                    <td
                      key={col.key}
                      className={`px-4 py-3 ${
                        col.align === 'right'
                          ? 'text-right'
                          : col.align === 'center'
                          ? 'text-center'
                          : 'text-left'
                      } ${col.stickyLeft ? 'sticky left-0 bg-white dark:bg-slate-900 z-10' : ''} ${col.className || ''}`}
                    >
                      {col.render(row)}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {footer}
    </div>
  );
}
