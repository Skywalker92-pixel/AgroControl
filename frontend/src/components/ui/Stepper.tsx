import React from 'react';
import { Check } from 'lucide-react';

export interface StepItem {
  id: string;
  label: string;
  description?: string;
}

export interface StepperProps {
  steps: StepItem[];
  currentIndex: number;
  className?: string;
}

export const Stepper: React.FC<StepperProps> = ({
  steps,
  currentIndex,
  className = '',
}) => {
  return (
    <ol
      aria-label="Progreso del flujo"
      className={`grid grid-cols-1 sm:grid-cols-3 gap-2 ${className}`}
    >
      {steps.map((step, index) => {
        const isDone = index < currentIndex;
        const isCurrent = index === currentIndex;
        return (
          <li
            key={step.id}
            aria-current={isCurrent ? 'step' : undefined}
            className={`flex items-center gap-2.5 p-2.5 rounded-card border text-xs transition-colors ${
              isCurrent
                ? 'bg-[#DCFCE7]/60 border-[#166534] text-[#0F172A]'
                : isDone
                ? 'bg-white border-[#BBF7D0] text-[#15803D]'
                : 'bg-[#F8FAFC] border-[#E2E8F0] text-[#64748B]'
            }`}
          >
            <span
              className={`w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-bold shrink-0 ${
                isCurrent
                  ? 'bg-[#166534] text-white'
                  : isDone
                  ? 'bg-[#15803D] text-white'
                  : 'bg-[#E2E8F0] text-[#475569]'
              }`}
            >
              {isDone ? <Check className="w-3.5 h-3.5" aria-hidden="true" /> : index + 1}
            </span>
            <div className="min-w-0">
              <span className="font-bold block truncate">{step.label}</span>
              {step.description && (
                <span className="text-[11px] opacity-80 block truncate">{step.description}</span>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
};
