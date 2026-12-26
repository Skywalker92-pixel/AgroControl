import React, { useEffect } from 'react';
import { AlertTriangle, X } from 'lucide-react';

interface MobileConfirmSheetProps {
  isOpen: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: 'danger' | 'primary';
  onConfirm: () => void;
  onCancel: () => void;
}

export const MobileConfirmSheet: React.FC<MobileConfirmSheetProps> = ({
  isOpen,
  title,
  message,
  confirmLabel = 'Confirmar',
  cancelLabel = 'Cancelar',
  variant = 'danger',
  onConfirm,
  onCancel,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onCancel]);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-sheet-title"
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-3 movil-backdrop-enter"
      onClick={onCancel}
    >
      <div
        className="w-full max-w-md rounded-3xl bg-white border border-[#ECE8DF] text-[#0F291E] shadow-2xl overflow-hidden movil-sheet-enter"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-4 py-3.5 bg-gradient-to-r from-[#0E3F24] to-[#1D7544]">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-white/15 border border-white/25 flex items-center justify-center text-[#FDE68A] shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <h3 id="confirm-sheet-title" className="text-sm font-black !text-white">
              {title}
            </h3>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Cerrar diálogo"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-white/90 hover:bg-white/15"
          >
            <X className="w-5 h-5 !text-white" />
          </button>
        </div>

        <div className="p-5 bg-white">
          <p className="text-sm text-[#374151] leading-relaxed">{message}</p>
        </div>

        <div className="px-4 py-3.5 bg-[#FBF8F1] border-t border-[#ECE8DF] grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[44px] px-4 py-2.5 rounded-xl bg-white border border-[#DCD6C9] text-[#0F291E] font-bold text-xs active:scale-[0.98] transition-transform"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`min-h-[44px] px-4 py-2.5 rounded-xl font-black text-xs active:scale-[0.98] transition-transform !text-white ${
              variant === 'danger'
                ? 'bg-[#DC2626] hover:bg-[#B91C1C]'
                : 'bg-[#1B7A43] hover:bg-[#145E33]'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
