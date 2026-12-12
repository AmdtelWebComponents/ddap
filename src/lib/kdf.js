import { utf8 } from './bytes.js';

const subtle = globalThis.crypto.subtle;

/**
 * @param {Uint8Array} ikm
 * @param {{ salt?: Uint8Array, info: string, length: number }} options
 */
export async function hkdfSha256(ikm, { salt = new Uint8Array(0), info, length }) {
  const key = await subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  const bits = await subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info: utf8(info) }, key, length * 8);
  return new Uint8Array(bits);
}

/**
 * @param {string} passphrase
 * @param {{ salt: Uint8Array, iterations: number, length: number }} options
 */
export async function pbkdf2Sha512(passphrase, { salt, iterations, length }) {
  const key = await subtle.importKey('raw', utf8(passphrase.normalize('NFKC')), 'PBKDF2', false, ['deriveBits']);
  const bits = await subtle.deriveBits({ name: 'PBKDF2', salt, iterations, hash: 'SHA-512' }, key, length * 8);
  return new Uint8Array(bits);
}
