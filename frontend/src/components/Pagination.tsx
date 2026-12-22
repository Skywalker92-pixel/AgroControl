import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

interface PaginationProps {
  paginaActual: number;
  totalRegistros: number;
  porPagina: number;
  onCambiarPagina: (nuevaPagina: number) => void;
}

export const Pagination: React.FC<PaginationProps> = ({
  paginaActual,
  totalRegistros,
  porPagina,
  onCambiarPagina,
}) => {
  const totalPaginas = Math.max(1, Math.ceil(totalRegistros / porPagina));
  if (totalRegistros <= porPagina) return null;

  const inicio = (paginaActual - 1) * porPagina + 1;
  const fin = Math.min(paginaActual * porPagina, totalRegistros);

  return (
    <div className="flex flex-col sm:flex-row items-center justify-between gap-3 px-4 py-3 border-t border-slate-200 bg-slate-50/70 text-sm text-slate-600 print:hidden">
      <div>
        Mostrando <span className="font-semibold text-slate-800">{inicio}</span>–
        <span className="font-semibold text-slate-800">{fin}</span> de{' '}
        <span className="font-semibold text-slate-800">{totalRegistros}</span> registros
      </div>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => onCambiarPagina(Math.max(1, paginaActual - 1))}
          disabled={paginaActual <= 1}
          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
        >
          <ChevronLeft className="w-4 h-4" />
          Anterior
        </button>
        <span className="px-2 font-medium text-slate-700">
          Página {paginaActual} de {totalPaginas}
        </span>
        <button
          type="button"
          onClick={() => onCambiarPagina(Math.min(totalPaginas, paginaActual + 1))}
          disabled={paginaActual >= totalPaginas}
          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
        >
          Siguiente
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
