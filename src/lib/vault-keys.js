// The vault root and Nostr key come from the wallet signature, which only the wallet holder can produce.
import { secp256k1 } from '@noble/curves/secp256k1.js';
import { getPublicKey } from 'nostr-tools';
import { hkdfSha256 } from './kdf.js';

const ROOT_INFO = 'closeby/vault-root/v1';
const NOSTR_SECRET_INFO = 'closeby/nostr-nsec/v1';

/**
 * @param {Uint8Array} walletSignature 64-byte Ed25519 signature over the vault key message
 */
export function deriveVaultRoot(walletSignature) {
  return hkdfSha256(walletSignature, { info: ROOT_INFO, length: 64 });
}

/**
 * Returns a 32-byte secp256k1 secret (nsec) and its x-only public key (npub, hex).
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
