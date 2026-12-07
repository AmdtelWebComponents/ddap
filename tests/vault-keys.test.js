import { test } from 'node:test';
import { deepStrictEqual, match, notDeepStrictEqual, strictEqual } from 'node:assert/strict';
import { deriveNostrKeys, deriveVaultRoot } from '../src/lib/vault-keys.js';
import { getPublicKey } from 'nostr-tools';

test('derives the same nsec and npub from the same wallet signature', async () => {
  const signature = new Uint8Array(64).fill(9);
  const first = await deriveNostrKeys(await deriveVaultRoot(signature));
  const second = await deriveNostrKeys(await deriveVaultRoot(signature));
  deepStrictEqual(first.secretKey, second.secretKey);
  strictEqual(first.publicKey, second.publicKey);
});

test('derives a different nsec for a different wallet signature', async () => {
  const a = await deriveNostrKeys(await deriveVaultRoot(new Uint8Array(64).fill(9)));
  const b = await deriveNostrKeys(await deriveVaultRoot(new Uint8Array(64).fill(10)));
  notDeepStrictEqual(a.secretKey, b.secretKey);
});

test('returns a 32-byte secret whose public key is the npub', async () => {
  const keys = await deriveNostrKeys(await deriveVaultRoot(new Uint8Array(64).fill(9)));
  strictEqual(keys.secretKey.length, 32);
  match(keys.publicKey, /^[0-9a-f]{64}$/);
  strictEqual(getPublicKey(keys.secretKey), keys.publicKey);
});
