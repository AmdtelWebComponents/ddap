// CIP-8 / CIP-30 signData challenge-response. Phase 2 verifies locally; ledger checks are deferred.
import { ed25519 } from '@noble/curves/ed25519.js';
import { blake2b } from '@noble/hashes/blake2.js';
import { decodeCbor, encodeCbor } from './cbor.js';

export const CHALLENGE_TTL_MS = 5 * 60_000;

const COSE_HEADER_ALG = 1;
const COSE_ALG_EDDSA = -8;
const COSE_KEY_KTY = 1;
const COSE_KEY_ALG = 3;
const COSE_KEY_CRV = -1;
const COSE_KEY_X = -2;
const COSE_KTY_OKP = 1;
const COSE_CRV_ED25519 = 6;
const PAYMENT_KEY_HASH_TYPES = [0, 2, 4, 6];
const NETWORK_NAMES = { 0: 'testnet', 1: 'mainnet' };

const encoder = new TextEncoder();

/** @param {string} address */
function networkName(address) {
  const name = NETWORK_NAMES[bytesFromHex(address)[0] & 0x0f];
  if (!name) throw new Error('Unsupported wallet network.');
  return name;
}

/**
 * @param {{ domain: string, address: string, now?: number, nonce?: string }} options
 * @returns {{ message: string, nonce: string, expiresAt: number }}
 */
export function createChallenge({ domain, address, now = Date.now(), nonce = randomNonce() }) {
  const expiresAt = now + CHALLENGE_TTL_MS;
  const message = [
    'Closeby sign-in',
    `Domain: ${domain}`,
    `Address: ${address}`,
    `Network: ${networkName(address)}`,
    `Nonce: ${nonce}`,
    `Issued at: ${new Date(now).toISOString()}`,
    `Expires at: ${new Date(expiresAt).toISOString()}`,
  ].join('\n');
  return { message, nonce, expiresAt };
}

const BECH32_ALPHABET = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
const BECH32_GENERATOR = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];

function bech32Polymod(values) {
  let chk = 1;
  for (const value of values) {
    const top = chk >>> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ value;
    for (let i = 0; i < 5; i++) if ((top >>> i) & 1) chk ^= BECH32_GENERATOR[i];
  }
  return chk;
}

function convertBits(data, from, to) {
  let acc = 0;
  let bits = 0;
  const out = [];
  const maxValue = (1 << to) - 1;
  for (const value of data) {
    acc = ((acc << from) | value) & 0xffff;
    bits += from;
    while (bits >= to) {
      bits -= to;
      out.push((acc >>> bits) & maxValue);
    }
  }
  if (bits > 0) out.push((acc << (to - bits)) & maxValue);
  return out;
}

/**
 * Encodes a hex address as bech32 (CIP-5). Some wallets look up signData addresses in this form.
 * @param {string} hex
 */
export function bech32FromAddress(hex) {
  const prefix = networkName(hex) === 'mainnet' ? 'addr' : 'addr_test';
  const data = convertBits(bytesFromHex(hex), 8, 5);
  const prefixValues = [...prefix].map((char) => char.charCodeAt(0));
  const expanded = [...prefixValues.map((code) => code >> 5), 0, ...prefixValues.map((code) => code & 31)];
  const polymod = bech32Polymod([...expanded, ...data, 0, 0, 0, 0, 0, 0]) ^ 1;
  const checksum = Array.from({ length: 6 }, (_, i) => (polymod >>> (5 * (5 - i))) & 31);
  return `${prefix}1${[...data, ...checksum].map((value) => BECH32_ALPHABET[value]).join('')}`;
}

/** @param {string} message */
export function challengePayloadHex(message) {
  return hexFromBytes(encoder.encode(message));
}

/**
 * Verifies a CIP-30 signData result against the exact challenge message and the claimed address.
 * @param {{
 *   address: string,
 *   message: string,
 *   expiresAt: number,
 *   signature: { signature: string, key: string },
 *   now?: number,
 * }} input
 */
export function verifyChallengeSignature({ address, message, expiresAt, signature, now = Date.now() }) {
  if (now > expiresAt) throw new Error('This sign-in request expired. Try again.');

  const addressBytes = bytesFromHex(address);
  networkName(address);
  const paymentKeyHash = paymentKeyHashFromAddress(addressBytes);

  const sign1 = decodeCbor(bytesFromHex(signature.signature));
  if (!Array.isArray(sign1) || sign1.length !== 4) throw new Error('Invalid signature format.');
  const [protectedBytes, , payload, signatureBytes] = sign1;
  if (!(protectedBytes instanceof Uint8Array) || !(payload instanceof Uint8Array) || !(signatureBytes instanceof Uint8Array)) {
    throw new Error('Invalid signature format.');
  }
  if (signatureBytes.length !== 64) throw new Error('Invalid signature format.');

  const protectedHeader = decodeCbor(protectedBytes);
  if (!(protectedHeader instanceof Map)) throw new Error('Invalid signature format.');
  if (protectedHeader.get(COSE_HEADER_ALG) !== COSE_ALG_EDDSA) throw new Error('Unsupported signature algorithm.');
  if (!bytesEqual(protectedHeader.get('address'), addressBytes)) throw new Error('Signature address mismatch.');

  if (!bytesEqual(payload, encoder.encode(message))) throw new Error('Signature does not match this challenge.');

  const coseKey = decodeCbor(bytesFromHex(signature.key));
  if (!(coseKey instanceof Map)) throw new Error('Invalid public key format.');
  if (coseKey.get(COSE_KEY_KTY) !== COSE_KTY_OKP || coseKey.get(COSE_KEY_CRV) !== COSE_CRV_ED25519) {
    throw new Error('Unsupported public key type.');
  }
  if (coseKey.get(COSE_KEY_ALG) !== undefined && coseKey.get(COSE_KEY_ALG) !== COSE_ALG_EDDSA) {
    throw new Error('Unsupported public key type.');
  }
  const publicKey = coseKey.get(COSE_KEY_X);
  if (!(publicKey instanceof Uint8Array) || publicKey.length !== 32) throw new Error('Invalid public key format.');

  if (!bytesEqual(blake2b(publicKey, { dkLen: 28 }), paymentKeyHash)) {
    throw new Error('Signing key does not belong to this address.');
  }

  const sigStructure = encodeCbor(['Signature1', protectedBytes, new Uint8Array(0), payload]);
  if (!ed25519.verify(signatureBytes, sigStructure, publicKey)) throw new Error('Signature verification failed.');

  return { address, verified: true };
}

/** @param {Uint8Array} addressBytes */
function paymentKeyHashFromAddress(addressBytes) {
  if (!PAYMENT_KEY_HASH_TYPES.includes(addressBytes[0] >> 4) || addressBytes.length < 29) {
    throw new Error('Unsupported address type. Use a Shelley payment address.');
  }
  return addressBytes.slice(1, 29);
}

function randomNonce() {
  return hexFromBytes(crypto.getRandomValues(new Uint8Array(16)));
}

/** @param {Uint8Array | undefined} a @param {Uint8Array} b */
function bytesEqual(a, b) {
  if (!(a instanceof Uint8Array) || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i];
  return diff === 0;
}

/** @param {string} hex */
export function bytesFromHex(hex) {
  if (typeof hex !== 'string' || hex.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(hex)) {
    throw new Error('Invalid hex value.');
  }
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i += 1) bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return bytes;
}

/** @param {Uint8Array} bytes */
export function hexFromBytes(bytes) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}
