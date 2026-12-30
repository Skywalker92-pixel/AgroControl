import { describe, it, expect } from 'vitest';
import { fixMojibake } from './textNormalize';

describe('fixMojibake', () => {
  it('corrige nombres de almacenes y zonas con doble codificación UTF-8/Latin-1', () => {
    expect(fixMojibake('AlmacÃ©n Central (Local Comercial)')).toBe(
      'Almacén Central (Local Comercial)',
    );
    expect(fixMojibake('Zona B (AgroquÃ­micos y Botellas)')).toBe(
      'Zona B (Agroquímicos y Botellas)',
    );
    expect(fixMojibake('DepÃ³sito CaÃ±ete')).toBe('Depósito Cañete');
  });

  it('deja intactos los textos que ya están correctamente codificados', () => {
    expect(fixMojibake('Almacén Central (Local Comercial)')).toBe(
      'Almacén Central (Local Comercial)',
    );
    expect(fixMojibake('')).toBe('');
  });
});
