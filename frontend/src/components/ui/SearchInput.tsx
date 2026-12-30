import React from 'react';
import { Search, X } from 'lucide-react';

export interface SearchInputProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
}

export const SearchInput: React.FC<SearchInputProps> = ({
  value,
  onChange,
  placeholder = 'Buscar...',
  ariaLabel = 'Buscar registros',
  className = '',
}) => {
  return (
    <div className={`relative ${className}`}>
      <Search
        className="w-4 h-4 text-[#5A6B62] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
        aria-hidden="true"
      />
      <input
        type="search"
        aria-label={ariaLabel}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full min-h-[40px] pl-9 pr-8 py-2 text-sm text-[#0F291E] bg-[#F4F1EA] border border-[#DCD6C9] rounded-field placeholder-[#5A6B62] focus:outline-none focus:ring-2 focus:ring-[#1B7A43]/30 focus:border-[#1B7A43]"
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange('')}
          aria-label="Limpiar búsqueda"
          className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-btn text-[#5A6B62] hover:text-[#0F291E] hover:bg-[#ECE8DF]"
        >
          <X className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      )}
    </div>
  );
};
