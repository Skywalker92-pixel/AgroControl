import { useEffect, useState } from 'react';

/**
 * Retrasa la propagación de un valor (ej. búsqueda) para evitar
 * filtrados o peticiones HTTP en cada pulsación de tecla.
 */
export function useDebounce<T>(value: T, delayMs = 250): T {
  const [debounced, setDebounced] = useState<T>(value);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);

  return debounced;
}
