import React, { useMemo, useState } from 'react';
import { Compass, ArrowLeft, ArrowRight, Check } from 'lucide-react';
import { Modal, Button } from './ui';
import { useAuthStore } from '../store/authStore';

interface TourStep {
  titulo: string;
  descripcion: string;
  ubicacion: string;
}

export interface OnboardingTourProps {
  isOpen: boolean;
  onClose: () => void;
}

export const OnboardingTour: React.FC<OnboardingTourProps> = ({ isOpen, onClose }) => {
  const usuario = useAuthStore((s) => s.usuario);
  const [stepIndex, setStepIndex] = useState(0);

  const steps = useMemo<TourStep[]>(() => {
    const base: TourStep[] = [
      {
        titulo: 'Selector de Almacén Activo',
        descripcion:
          'En la parte superior siempre verás el almacén donde estás operando. Puedes cambiarlo haciendo clic en cualquier parte del selector o en su flecha.',
        ubicacion: 'Barra superior (Header)',
      },
    ];

    if (usuario?.rol === 'OPERADOR_ALMACEN') {
      base.push(
        {
          titulo: 'Movimientos de Inventario',
          descripcion:
            'Registra ingresos, salidas, traslados y ajustes físicos con vista previa del stock resultante antes de confirmar.',
          ubicacion: 'Menú lateral → Movimientos',
        },
        {
          titulo: 'Stock & Kárdex',
          descripcion:
            'Consulta en tiempo real el Stock Físico, Reservado y Disponible, además de la conciliación contra el Kárdex.',
          ubicacion: 'Menú lateral → Stock & Kárdex',
        },
      );
    } else if (usuario?.rol === 'VENDEDOR') {
      base.push({
        titulo: 'Módulo Comercial y Ruta',
        descripcion:
          'Accede a tus proformas, clientes y a la App Móvil de Ruta para registrar ventas incluso sin conexión.',
        ubicacion: 'Menú lateral → Pedidos / App Móvil',
      });
    } else {
      base.push(
        {
          titulo: 'Catálogo, Precios y Movimientos',
          descripcion:
            'Administra productos, presentaciones y listas de precios, y controla entradas, salidas, traslados y ajustes con vista previa.',
          ubicacion: 'Menú lateral → Inventario',
        },
        {
          titulo: 'Control, Auditoría y Empresa',
          descripcion:
            'Supervisa usuarios, revisa la bitácora de auditoría con cambios antes/después y actualiza los datos fiscales de tu empresa.',
          ubicacion: 'Menú lateral → Administración',
        },
      );
    }

    base.push({
      titulo: 'Ayuda y Seguridad Personal',
      descripcion:
        'Desde la barra superior puedes abrir el Centro de Ayuda cuando lo necesites o actualizar tu contraseña personal.',
      ubicacion: 'Botones "?" y Perfil en la barra superior',
    });

    return base;
  }, [usuario?.rol]);

  const current = steps[Math.min(stepIndex, steps.length - 1)];
  const isLast = stepIndex >= steps.length - 1;

  const marcarCompletado = () => {
    if (usuario?.id) {
      localStorage.setItem(`agrocontrol_tour_done_${usuario.id}`, '1');
    }
    setStepIndex(0);
    onClose();
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={marcarCompletado}
      title="Recorrido Rápido de Bienvenida"
      subtitle={`Paso ${stepIndex + 1} de ${steps.length} · Adaptado a tu rol`}
      size="md"
      footer={
        <div className="flex w-full items-center justify-between gap-2">
          <Button variant="ghost" size="sm" onClick={marcarCompletado}>
            Omitir recorrido
          </Button>
          <div className="flex items-center gap-2">
            {stepIndex > 0 && (
              <Button
                variant="outline"
                size="sm"
                leftIcon={<ArrowLeft className="w-3.5 h-3.5" />}
                onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
              >
                Anterior
              </Button>
            )}
            {isLast ? (
              <Button
                variant="primary"
                size="sm"
                leftIcon={<Check className="w-3.5 h-3.5" />}
                onClick={marcarCompletado}
              >
                Finalizar
              </Button>
            ) : (
              <Button
                variant="primary"
                size="sm"
                rightIcon={<ArrowRight className="w-3.5 h-3.5" />}
                onClick={() => setStepIndex((i) => Math.min(steps.length - 1, i + 1))}
              >
                Siguiente
              </Button>
            )}
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="flex items-start gap-3 p-4 rounded-card bg-[#DCFCE7]/50 border border-[#BBF7D0]">
          <div className="w-9 h-9 rounded-lg bg-[#166534] text-white flex items-center justify-center shrink-0">
            <Compass className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#166534]">
              {current.ubicacion}
            </span>
            <h4 className="text-sm font-bold text-[#0F172A]">{current.titulo}</h4>
            <p className="text-xs text-[#475569] leading-relaxed">{current.descripcion}</p>
          </div>
        </div>

        <div className="flex items-center justify-center gap-1.5">
          {steps.map((_, idx) => (
            <span
              key={idx}
              className={`h-1.5 rounded-full transition-all ${
                idx === stepIndex ? 'w-6 bg-[#166534]' : 'w-2 bg-[#CBD5E1]'
              }`}
            />
          ))}
        </div>
      </div>
    </Modal>
  );
};
