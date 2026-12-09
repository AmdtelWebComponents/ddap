// Vault payload encryption: ML-KEM-768 encapsulation plus a passphrase factor, sealed with AES-256-GCM.
import { ml_kem768 } from '@noble/post-quantum/ml-kem.js';
import { concatBytes, randomBytes, utf8 } from './bytes.js';
import { hkdfSha256, pbkdf2Sha512 } from './kdf.js';
import { CorruptPacketError, WrongPassphraseError } from './vault-errors.js';

export const PACKET_VERSION = 1;
// OWASP guidance for PBKDF2-HMAC-SHA512.
const PBKDF2_SHA512_ITERATIONS = 210_000;
const SALT_BYTES = 16;
const IV_BYTES = 12;
const KEM_CIPHERTEXT_BYTES = ml_kem768.lengths.cipherText;
const HEADER_BYTES = 1 + SALT_BYTES + KEM_CIPHERTEXT_BYTES + IV_BYTES;
const KEM_SEED_INFO = 'closeby/ml-kem-768/v2';
const CONTENT_KEY_INFO = 'closeby/vault-content-key/v2';

/**
 * Derives the ML-KEM-768 key pair from the vault root, so any device with the wallet can recover it.
 * @param {Uint8Array} root
 */
export async function deriveKemKeyPair(root) {
  const seed = await hkdfSha256(root, { info: KEM_SEED_INFO, length: 64 });
  const { publicKey, secretKey } = ml_kem768.keygen(seed);
  return { publicKey, secretKey };
}

/**
 * Packet layout: version(1) | salt(16) | kemCiphertext(1088) | iv(12) | aesGcmCiphertext.
 * The header and identity are bound as AES-GCM additional data.
 * @param {{ identity: string, plaintext: Uint8Array, passphrase: string, kemPublicKey: Uint8Array }} input
 * @returns {Promise<Uint8Array>}
 */
export async function sealPayload({ identity, plaintext, passphrase, kemPublicKey }) {
  const salt = randomBytes(SALT_BYTES);
  const iv = randomBytes(IV_BYTES);
  const { cipherText, sharedSecret } = ml_kem768.encapsulate(kemPublicKey);
  const header = concatBytes(Uint8Array.of(PACKET_VERSION), salt, cipherText, iv);
  const key = await contentKey({ passphrase, salt, sharedSecret });
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: concatBytes(utf8(identity), header), tagLength: 128 },
    key,
    plaintext,
  );
  return concatBytes(header, new Uint8Array(ciphertext));
}

/**
 * Opens a sealed packet.
 * Throws CorruptPacketError when the header or version is invalid. Throws WrongPassphraseError when the
 * AES-GCM tag fails, which covers wrong keys, passphrases, identities, and altered ciphertext.
 * @param {{ identity: string, packet: Uint8Array, passphrase: string, kemSecretKey: Uint8Array }} input
 * @returns {Promise<Uint8Array>}
 */
export async function openPayload({ identity, packet, passphrase, kemSecretKey }) {
  if (!(packet instanceof Uint8Array) || packet.length <= HEADER_BYTES || packet[0] !== PACKET_VERSION) {
    throw new CorruptPacketError();
  }
  const header = packet.subarray(0, HEADER_BYTES);
  const salt = header.subarray(1, 1 + SALT_BYTES);
  const kemCiphertext = header.subarray(1 + SALT_BYTES, 1 + SALT_BYTES + KEM_CIPHERTEXT_BYTES);
  const iv = header.subarray(HEADER_BYTES - IV_BYTES);
  const sharedSecret = ml_kem768.decapsulate(kemCiphertext, kemSecretKey);
  const key = await contentKey({ passphrase, salt, sharedSecret });
  try {
    const plaintext = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv, additionalData: concatBytes(utf8(identity), header), tagLength: 128 },
      key,
      packet.subarray(HEADER_BYTES),
    );
    return new Uint8Array(plaintext);
  } catch {
    throw new WrongPassphraseError();
  }
}

/** Both factors are required: the ML-KEM shared secret and the passphrase-derived key. */
async function contentKey({ passphrase, salt, sharedSecret }) {
  const passphraseKey = await pbkdf2Sha512(passphrase, { salt, iterations: PBKDF2_SHA512_ITERATIONS, length: 32 });
  const raw = await hkdfSha256(concatBytes(sharedSecret, passphraseKey), {
    salt,
    info: CONTENT_KEY_INFO,
    length: 32,
  });
  return crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}
