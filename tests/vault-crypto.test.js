import { test } from 'node:test';
import { deepStrictEqual, rejects } from 'node:assert/strict';
import { createVaultSession, openVault, sealVault } from '../src/lib/vault-crypto.js';
import { createMemoryStorage, createVaultStore } from '../src/lib/vault-store.js';

const identity = 'addr_test1example';
const passphrase = 'correct horse battery';
const data = { schema: 1, profile: { displayName: 'Ada', avatarUrl: '', bio: 'Hi' } };

test('round-trips vault contents with the right passphrase and identity', async () => {
  const session = await createVaultSession(passphrase);
  const envelope = await sealVault(session, identity, data);
  const opened = await openVault(envelope, identity, passphrase);
  deepStrictEqual(opened.data, data);
});

test('rejects the wrong passphrase', async () => {
  const envelope = await sealVault(await createVaultSession(passphrase), identity, data);
  await rejects(openVault(envelope, identity, 'wrong passphrase here'), /Could not open the vault/);
});

test('rejects a different wallet identity', async () => {
  const envelope = await sealVault(await createVaultSession(passphrase), identity, data);
  await rejects(openVault(envelope, 'addr_test1other', passphrase), /Could not open the vault/);
});

test('rejects tampered ciphertext', async () => {
  const envelope = await sealVault(await createVaultSession(passphrase), identity, data);
  const bytes = Buffer.from(envelope.ciphertext, 'base64');
  bytes[0] ^= 0xff;
  await rejects(openVault({ ...envelope, ciphertext: bytes.toString('base64') }, identity, passphrase), /Could not open the vault/);
});

test('rejects malformed envelopes', async () => {
  await rejects(openVault({ format: 'other' }, identity, passphrase), /Unsupported vault file/);
  await rejects(openVault(null, identity, passphrase), /Unsupported vault file/);
});

test('stores vault text per identity', async () => {
  const store = createVaultStore(createMemoryStorage());
  await store.save(identity, '{"ok":true}');
  deepStrictEqual(await store.load(identity), '{"ok":true}');
  deepStrictEqual(await store.load('addr_test1other'), null);
});
