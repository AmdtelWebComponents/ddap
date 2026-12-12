import { ed25519 } from '@noble/curves/ed25519.js';
import { blake2b } from '@noble/hashes/blake2.js';
import { bytesFromHex, hexFromBytes } from '../../src/lib/cardano-auth.js';
import { concatBytes } from '../../src/lib/bytes.js';
import { encodeCbor } from '../../src/lib/cbor.js';

// Signs like a CIP-30 wallet: deterministic Ed25519 over a CIP-8 Sig_structure for a payment key.
export function createFakeWallet(seedByte = 1) {
  const seed = new Uint8Array(32).fill(seedByte);
  const publicKey = ed25519.getPublicKey(seed);
  const addressBytes = concatBytes(Uint8Array.of(0x00), blake2b(publicKey, { dkLen: 28 }), new Uint8Array(28));
  const keyHex = hexFromBytes(encodeCbor(new Map([[1, 1], [3, -8], [-1, 6], [-2, publicKey]])));
  return {
    address: hexFromBytes(addressBytes),
    async signData(_bech32Address, payloadHex) {
      const payload = bytesFromHex(payloadHex);
      const protectedBytes = encodeCbor(new Map([[1, -8], ['address', addressBytes]]));
      const sigStructure = encodeCbor(['Signature1', protectedBytes, new Uint8Array(0), payload]);
      const signature = ed25519.sign(sigStructure, seed);
      return { signature: hexFromBytes(encodeCbor([protectedBytes, new Map(), payload, signature])), key: keyHex };
    },
  };
}
