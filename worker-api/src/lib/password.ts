import * as bcrypt from 'bcryptjs';

const PBKDF2_PREFIX = 'pbkdf2$sha256';
const PBKDF2_ITERATIONS = 100_000;
const SALT_BYTES = 16;
const HASH_BITS = 256;

// Hash PBKDF2 constante para mitigar enumeración por tiempos en login fallido (~3ms nativos)
const DUMMY_PBKDF2_HASH =
  'pbkdf2$sha256$100000$00112233445566778899aabbccddeeff$0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

function hexToBytes(hex: string): Uint8Array | null {
  if (hex.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(hex)) return null;
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

async function derivePbkdf2(
  plain: string,
  salt: Uint8Array,
  iterations: number,
): Promise<Uint8Array> {
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    enc.encode(plain),
    { name: 'PBKDF2' },
    false,
    ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    HASH_BITS,
  );
  return new Uint8Array(bits);
}

/**
 * Genera un hash seguro PBKDF2-SHA256 usando WebCrypto nativo (C++ / hardware en Cloudflare Workers).
 * Formato: pbkdf2$sha256$<iteraciones>$<saltHex>$<hashHex>
 */
export async function hashPassword(plain: string): Promise<string> {
  const salt = new Uint8Array(SALT_BYTES);
  crypto.getRandomValues(salt);
  const derived = await derivePbkdf2(plain, salt, PBKDF2_ITERATIONS);
  return `${PBKDF2_PREFIX}$${PBKDF2_ITERATIONS}$${bytesToHex(salt)}$${bytesToHex(derived)}`;
}

/**
 * Verifica una contraseña soportando tanto WebCrypto PBKDF2 (~3ms) como hashes bcrypt legacy.
 * Si el hash era bcrypt válido, marca `needsRehash: true` para migración transparente a PBKDF2.
 */
export async function verifyPassword(
  plain: string,
  storedHash: string,
): Promise<{ valid: boolean; needsRehash: boolean }> {
  if (storedHash.startsWith(`${PBKDF2_PREFIX}$`)) {
    const parts = storedHash.split('$');
    if (parts.length !== 5) return { valid: false, needsRehash: false };
    const iterations = Number(parts[2]);
    const salt = hexToBytes(parts[3]);
    const expected = hexToBytes(parts[4]);
    if (!Number.isInteger(iterations) || iterations < 10_000 || !salt || !expected) {
      return { valid: false, needsRehash: false };
    }
    const derived = await derivePbkdf2(plain, salt, iterations);
    return {
      valid: constantTimeEqual(derived, expected),
      needsRehash: iterations < PBKDF2_ITERATIONS,
    };
  }

  // Compatibilidad transparente con hashes bcrypt legacy ($2a$, $2b$, $2y$)
  if (
    storedHash.startsWith('$2a$') ||
    storedHash.startsWith('$2b$') ||
    storedHash.startsWith('$2y$')
  ) {
    const valid = await bcrypt.compare(plain, storedHash);
    return { valid, needsRehash: valid };
  }

  return { valid: false, needsRehash: false };
}

/**
 * Operación dummy en tiempo constante para evitar enumeración de usuarios inexistentes/inactivos.
 */
export async function verifyDummyPassword(plain: string): Promise<void> {
  await verifyPassword(plain, DUMMY_PBKDF2_HASH);
}
