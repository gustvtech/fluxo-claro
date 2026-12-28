import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

function scryptAsync(
  password: string,
  salt: Buffer,
  keyLength: number,
  options: { N: number; r: number; p: number },
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, keyLength, options, (error, derived) => {
      if (error) reject(error);
      else resolve(derived);
    });
  });
}

/**
 * Hash de senha com scrypt (biblioteca padrão do Node, sem dependência
 * extra). Formato versionado pelos parâmetros:
 * `scrypt$N$r$p$<salt base64>$<hash base64>` — assim os parâmetros podem
 * subir no futuro sem invalidar hashes antigos. A senha em texto puro
 * nunca é persistida nem registrada.
 */
const N = 16384;
const R = 8;
const P = 1;
const KEY_LENGTH = 64;

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const derived = (await scryptAsync(password, salt, KEY_LENGTH, {
    N,
    r: R,
    p: P,
  }));
  return [
    'scrypt',
    String(N),
    String(R),
    String(P),
    salt.toString('base64'),
    derived.toString('base64'),
  ].join('$');
}

export async function verifyPassword(
  password: string,
  stored: string,
): Promise<boolean> {
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, n, r, p, saltB64, hashB64] = parts;
  const expected = Buffer.from(hashB64, 'base64');
  if (expected.length === 0) return false;
  try {
    const derived = (await scryptAsync(
      password,
      Buffer.from(saltB64, 'base64'),
      expected.length,
      { N: Number(n), r: Number(r), p: Number(p) },
    )) as Buffer;
    return timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}
