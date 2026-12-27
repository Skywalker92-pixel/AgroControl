import React, { useState } from 'react';
import { BookOpen, Compass, ChevronRight } from 'lucide-react';
import { Modal, Button, SearchInput } from './ui';

interface GuiaItem {
  id: string;
  titulo: string;
  ruta: string;
  pasos: string[];
}

const GUIAS_AYUDA: GuiaItem[] = [
  {
    id: 'productos',
    titulo: 'Registrar productos y precios',
    ruta: 'Inventario → Catálogo & Precios (/catalogo)',
    pasos: [
      'Presiona "Nuevo producto" y completa código interno, nombre, categoría y unidad base.',
      'Guarda el producto y usa "+ Pres." si necesitas presentaciones (ej. Caja x12).',
      'Usa el botón de precios para definir tarifas en Lista Mayorista o Lista Minorista.',
    ],
  },
  {
    id: 'ingresos',
    titulo: 'Registrar ingresos de mercadería',
    ruta: 'Inventario → Movimientos → Ingreso (Compra) (/movimientos)',
    pasos: [
      'Selecciona la tarjeta verde "Ingreso (Compra)".',
      'Elige el almacén destino, producto, presentación o unidades sueltas y costo unitario.',
      'Revisa la vista previa de stock resultante antes de confirmar.',
    ],
  },
  {
    id: 'salidas',
    titulo: 'Realizar salidas de almacén',
    ruta: 'Inventario → Movimientos → Salida de Almacén (/movimientos)',
    pasos: [
      'Selecciona la tarjeta "Salida de Almacén" y verifica el stock disponible mostrado.',
      'Indica el concepto (salida manual, merma o consumo interno) y el motivo obligatorio.',
      'Confirma la operación; el sistema valida que no excedas las existencias disponibles.',
    ],
  },
  {
    id: 'traslados',
    titulo: 'Trasladar productos entre almacenes',
    ruta: 'Inventario → Movimientos → Traslado Físico (/movimientos)',
    pasos: [
      'Elige almacén origen, almacén destino (distinto al origen) y producto.',
      'Verifica la vista previa en ambos almacenes; el traslado conserva el costo promedio real.',
      'Consulta la tabla "Historial de Traslados" al pie para confirmar la transferencia.',
    ],
  },
  {
    id: 'ajustes',
    titulo: 'Realizar ajustes por conteo físico',
    ruta: 'Inventario → Movimientos → Ajuste de Inventario (/movimientos)',
    pasos: [
      'Usa valores positivos (+X) si el conteo físico supera al sistema, o negativos (-X) si falta.',
      'Escribe una justificación clara del conteo realizado.',
    ],
  },
  {
    id: 'stock-kardex',
    titulo: 'Consultar existencias y revisar Kárdex',
    ruta: 'Inventario → Stock & Kárdex (/stock)',
    pasos: [
      'En "Matriz de Triple Saldo" diferencia Stock Físico, Reservado y Disponible.',
      'Cambia a "Libro de Kárdex" para ver entradas, salidas, costos unitarios y saldos del período.',
    ],
  },
  {
    id: 'discrepancia',
    titulo: 'Comprender una discrepancia de conciliación',
    ruta: 'Inventario → Stock & Kárdex (/stock) o Reportes & Conciliación (/reportes)',
    pasos: [
      'La conciliación compara la suma histórica del Kárdex contra el saldo físico actual.',
      'Si figura "Discrepancia", revisa los últimos movimientos del producto y notifica al Administrador.',
    ],
  },
  {
    id: 'password',
    titulo: 'Cambiar tu contraseña personal',
    ruta: 'Encabezado superior → Mi Perfil y Seguridad',
    pasos: [
      'Haz clic en tu nombre/usuario en la barra superior.',
      'Ingresa tu contraseña actual y define una nueva de 8 a 72 caracteres.',
    ],
  },
  {
    id: 'reportes',
    titulo: 'Consultar reportes disponibles',
    ruta: 'Reportes → Reportes & Conciliación (/reportes)',
    pasos: [
      'Accede a reportes de stock por almacén, movimientos Kárdex, menor stock, despachos y rutas.',
      'Puedes imprimir en formato A4 o exportar a CSV según los permisos de tu rol.',
    ],
  },
];

export interface HelpCenterModalProps {
  isOpen: boolean;
  onClose: () => void;
  onStartTour: () => void;
}

export const HelpCenterModal: React.FC<HelpCenterModalProps> = ({
  isOpen,
  onClose,
  onStartTour,
}) => {
  const [busqueda, setBusqueda] = useState('');

  const guiasFiltradas = GUIAS_AYUDA.filter((g) => {
    const q = busqueda.toLowerCase().trim();
    if (!q) return true;
    return (
      g.titulo.toLowerCase().includes(q) ||
      g.ruta.toLowerCase().includes(q) ||
      g.pasos.some((p) => p.toLowerCase().includes(q))
    );
  });

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Centro de Ayuda Operativa"
      subtitle="Guías rápidas sobre las rutas y flujos reales de AgroControl Pro"
      size="lg"
      footer={
        <div className="flex w-full items-center justify-between gap-2">
          <Button
            variant="secondary"
            size="sm"
            leftIcon={<Compass className="w-4 h-4" />}
            onClick={() => {
              onClose();
              onStartTour();
            }}
          >
            Repetir recorrido guiado
          </Button>
          <Button variant="primary" size="sm" onClick={onClose}>
            Entendido
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <SearchInput
          value={busqueda}
          onChange={setBusqueda}
          placeholder="Buscar guía (ej. traslado, kárdex, contraseña)..."
          ariaLabel="Buscar en el centro de ayuda"
        />

        <div className="space-y-3">
          {guiasFiltradas.map((guia) => (
            <div
              key={guia.id}
              className="p-4 rounded-card border border-[#E2E8F0] bg-[#F8FAFC] space-y-2"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                <h4 className="font-bold text-sm text-[#0F172A] flex items-center gap-2">
                  <BookOpen className="w-4 h-4 text-[#166534] shrink-0" aria-hidden="true" />
                  <span>{guia.titulo}</span>
                </h4>
                <span className="text-[11px] font-medium text-[#166534] bg-[#DCFCE7] px-2 py-0.5 rounded-full self-start sm:self-auto">
                  {guia.ruta}
                </span>
              </div>
              <ul className="space-y-1 text-xs text-[#475569]">
                {guia.pasos.map((paso, idx) => (
                  <li key={idx} className="flex items-start gap-1.5">
                    <ChevronRight className="w-3.5 h-3.5 text-[#166534] shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{paso}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </Modal>
  );
};
