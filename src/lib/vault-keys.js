// Keys derive from the wallet signature. Signing the vault message on a phishing site yields the same keys.
import { secp256k1 } from '@noble/curves/secp256k1.js';
import { getPublicKey } from 'nostr-tools';
import { hkdfSha256 } from './kdf.js';

const ROOT_INFO = 'closeby/vault-root/v2';
const NOSTR_SECRET_INFO = 'closeby/nostr-nsec/v2';

/**
 * The exact text the wallet signs. Changing any character changes every derived key.
 * @param {string} bech32Address
 */
export function vaultKeyMessage(bech32Address) {
  return [
    'Closeby vault key v1',
    '',
    'This signature derives your private vault keys.',
    'Only sign this message on the official Closeby app / site you trust.',
    'Never sign it on any other website or app.',
    '',
    `Address: ${bech32Address}`,
  ].join('\n');
}

/**
 * @param {Uint8Array} walletSignature 64-byte Ed25519 signature over the vault key message
 */
export function deriveVaultRoot(walletSignature) {
  return hkdfSha256(walletSignature, { info: ROOT_INFO, length: 64 });
}

/**
 * Returns a 32-byte secp256k1 secret (nsec) and its x-only public key (npub, hex).
 * The Nostr identity is classical, not post-quantum; only vault contents use ML-KEM.
 * @param {Uint8Array} root
 */
export async function deriveNostrKeys(root) {
  for (let counter = 0; ; counter += 1) {
    const secretKey = await hkdfSha256(root, { info: `${NOSTR_SECRET_INFO}/${counter}`, length: 32 });
    // Retries only when the output is not a valid secp256k1 scalar (about 2^-128 per attempt).
    if (secp256k1.utils.isValidSecretKey(secretKey)) {
      return { secretKey, publicKey: getPublicKey(secretKey) };
    }
  }
}
