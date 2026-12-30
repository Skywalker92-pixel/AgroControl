import { create } from 'zustand';
import { Ubicacion } from '../types';
import { fixMojibake } from '../lib/textNormalize';

interface WarehouseState {
  almacenActivo: Ubicacion | null;
  almacenes: Ubicacion[];
  setAlmacenActivo: (almacen: Ubicacion) => void;
  setAlmacenes: (almacenes: Ubicacion[]) => void;
}

export const useWarehouseStore = create<WarehouseState>((set) => {
  const hasStorage = typeof localStorage !== 'undefined';
  const almacenGuardado = hasStorage ? localStorage.getItem('agrocontrol_almacen_activo') : null;
  let almacenInicial: Ubicacion | null = null;
  if (almacenGuardado) {
    try {
      const parsed = JSON.parse(almacenGuardado);
      almacenInicial = parsed ? { ...parsed, nombre: fixMojibake(parsed.nombre) } : null;
    } catch {
      almacenInicial = null;
    }
  }

  return {
    almacenActivo: almacenInicial,
    almacenes: [],
    setAlmacenActivo: (almacen) => {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('agrocontrol_almacen_activo', JSON.stringify(almacen));
      }
      set({ almacenActivo: almacen });
    },
    setAlmacenes: (almacenes) => {
      set((state) => {
        // Sincronizar siempre el objeto activo con los datos frescos del servidor (evita caché obsoleta/mojibake)
        const coincidencia = state.almacenActivo
          ? almacenes.find((a) => a.id === state.almacenActivo?.id)
          : undefined;
        const activo =
          coincidencia ||
          almacenes.find((a) => a.tipo === 'ALMACEN') ||
          almacenes[0] ||
          null;
        if (typeof localStorage !== 'undefined') {
          if (activo) {
            localStorage.setItem('agrocontrol_almacen_activo', JSON.stringify(activo));
          } else {
            localStorage.removeItem('agrocontrol_almacen_activo');
          }
        }
        return { almacenes, almacenActivo: activo };
      });
    },
  };
});
