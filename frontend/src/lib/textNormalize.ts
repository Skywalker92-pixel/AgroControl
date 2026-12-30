const MOJIBAKE_MAP: Array<[RegExp, string]> = [
  [/Ã¡/g, 'á'],
  [/Ã©/g, 'é'],
  [/Ã­/g, 'í'],
  [/Ã³/g, 'ó'],
  [/Ãº/g, 'ú'],
  [/Ã±/g, 'ñ'],
  [/Ã¼/g, 'ü'],
  [/Ã/g, 'Á'],
  [/Ã‰/g, 'É'],
  [/Ã/g, 'Í'],
  [/Ã“/g, 'Ó'],
  [/Ãš/g, 'Ú'],
  [/Ã‘/g, 'Ñ'],
  [/Ãœ/g, 'Ü'],
];

/**
 * Corrige cadenas UTF-8 que fueron almacenadas con doble codificación Latin-1 (ej. "AlmacÃ©n" -> "Almacén").
 */
export function fixMojibake(value: string): string {
  if (!value || !value.includes('Ã')) return value;
  let result = value;
  for (const [pattern, replacement] of MOJIBAKE_MAP) {
    result = result.replace(pattern, replacement);
  }
  return result;
}
