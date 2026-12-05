// Vault encryption uses only WebCrypto. The key comes from a user passphrase, never from a wallet signature.

export const VAULT_FORMAT = 'closeby-vault';
export const VAULT_VERSION = 1;
export const MIN_PASSPHRASE_LENGTH = 12;

// OWASP guidance for PBKDF2-HMAC-SHA256.
const PBKDF2_ITERATIONS = 600_000;
const MIN_ACCEPTED_ITERATIONS = 310_000;
const MAX_ACCEPTED_ITERATIONS = 10_000_000;
const SALT_BYTES = 16;
const IV_BYTES = 12;

const encoder = new TextEncoder();

/**
 * @typedef {{ key: CryptoKey, salt: Uint8Array, iterations: number }} VaultSession
 */

/** @param {string} passphrase @returns {Promise<VaultSession>} */
export async function createVaultSession(passphrase) {
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  return deriveSession(passphrase, salt, PBKDF2_ITERATIONS);
}

/** @param {string} passphrase @param {Uint8Array} salt @param {number} iterations */
async function deriveSession(passphrase, salt, iterations) {
  const material = await crypto.subtle.importKey(
    'raw',
    encoder.encode(passphrase.normalize('NFKC')),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  const key = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
  return { key, salt, iterations };
}

/**
 * Encrypts a JSON-serializable value. The identity is authenticated but not secret.
 * @param {VaultSession} session @param {string} identity @param {unknown} data
 */
export async function sealVault(session, identity, data) {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const plaintext = encoder.encode(JSON.stringify(data));
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: additionalData(identity) },
    session.key,
    plaintext,
  );
  return {
    format: VAULT_FORMAT,
    version: VAULT_VERSION,
    kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations: session.iterations, salt: toBase64(session.salt) },
    cipher: { name: 'AES-GCM', iv: toBase64(iv) },
    ciphertext: toBase64(new Uint8Array(ciphertext)),
  };
}

/**
 * Decrypts a vault envelope. Throws a generic error for wrong passphrase, wrong identity, or tampering.
 * @param {unknown} envelope @param {string} identity @param {string} passphrase
 * @returns {Promise<{ session: VaultSession, data: unknown }>}
 */
export async function openVault(envelope, identity, passphrase) {
  const parsed = parseEnvelope(envelope);
  const session = await deriveSession(passphrase, parsed.salt, parsed.iterations);
  let plaintext;
  try {
    plaintext = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: parsed.iv, additionalData: additionalData(identity) },
      session.key,
      parsed.ciphertext,
    );
  } catch {
    throw new Error('Could not open the vault. Check the passphrase and the wallet address.');
  }
  return { session, data: JSON.parse(new TextDecoder().decode(plaintext)) };
}

/** @param {string} identity */
function additionalData(identity) {
  return encoder.encode(`${VAULT_FORMAT}:${VAULT_VERSION}:${identity}`);
}

/** @param {unknown} envelope */
function parseEnvelope(envelope) {
  const e = /** @type {any} */ (envelope);
  if (!e || e.format !== VAULT_FORMAT || e.version !== VAULT_VERSION) throw new Error('Unsupported vault file.');
  if (e.kdf?.name !== 'PBKDF2' || e.kdf?.hash !== 'SHA-256') throw new Error('Unsupported vault file.');
  if (e.cipher?.name !== 'AES-GCM') throw new Error('Unsupported vault file.');
  const iterations = e.kdf.iterations;
  if (!Number.isInteger(iterations) || iterations < MIN_ACCEPTED_ITERATIONS || iterations > MAX_ACCEPTED_ITERATIONS) {
    throw new Error('Unsupported vault file.');
  }
  const salt = fromBase64(e.kdf.salt);
  const iv = fromBase64(e.cipher.iv);
  const ciphertext = fromBase64(e.ciphertext);
  if (salt.length !== SALT_BYTES || iv.length !== IV_BYTES || ciphertext.length === 0) {
    throw new Error('Unsupported vault file.');
  }
  return { iterations, salt, iv, ciphertext };
}

/** @param {Uint8Array} bytes */
function toBase64(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/** @param {unknown} value */
function fromBase64(value) {
  if (typeof value !== 'string') throw new Error('Unsupported vault file.');
  const binary = atob(value);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}
