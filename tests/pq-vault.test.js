import { test } from 'node:test';
import { deepStrictEqual, ok, rejects, strictEqual } from 'node:assert/strict';
import { deriveVaultRoot } from '../src/lib/vault-keys.js';
import { ml_kem768 } from '@noble/post-quantum/ml-kem.js';
import { deriveKemKeyPair, openPayload, sealPayload } from '../src/lib/pq-vault.js';
import { utf8 } from '../src/lib/bytes.js';
import { CorruptPacketError, WrongPassphraseError } from '../src/lib/vault-errors.js';

const identity = 'k51qzi5uqu5examplename';
const passphrase = 'correct horse battery';
const plaintext = utf8('{"schema":1,"revision":1,"vault":{"displayName":"Ada"}}');
const kemFor = async (byte) => deriveKemKeyPair(await deriveVaultRoot(new Uint8Array(64).fill(byte)));

test('uses the standard ML-KEM-768 sizes', async () => {
  strictEqual(ml_kem768.lengths.cipherText, 1088);
  strictEqual((await kemFor(1)).publicKey.length, 1184);
});

test('round-trips plaintext with the right keys, passphrase, and identity', async () => {
  const kem = await kemFor(1);
  const packet = await sealPayload({ identity, plaintext, passphrase, kemPublicKey: kem.publicKey });
  const opened = await openPayload({ identity, packet, passphrase, kemSecretKey: kem.secretKey });
  strictEqual(new TextDecoder().decode(opened), new TextDecoder().decode(plaintext));
});

test('does not contain the plaintext in the packet', async () => {
  const kem = await kemFor(1);
  const packet = await sealPayload({ identity, plaintext, passphrase, kemPublicKey: kem.publicKey });
  ok(!Buffer.from(packet).includes(Buffer.from('Ada')));
});

test('rejects the wrong passphrase', async () => {
  const kem = await kemFor(1);
  const packet = await sealPayload({ identity, plaintext, passphrase, kemPublicKey: kem.publicKey });
  await rejects(openPayload({ identity, packet, passphrase: 'wrong passphrase here', kemSecretKey: kem.secretKey }), WrongPassphraseError);
});

test('rejects a KEM secret key from a different wallet', async () => {
  const kem = await kemFor(1);
  const other = await kemFor(2);
  const packet = await sealPayload({ identity, plaintext, passphrase, kemPublicKey: kem.publicKey });
  await rejects(openPayload({ identity, packet, passphrase, kemSecretKey: other.secretKey }), WrongPassphraseError);
});

test('rejects a different identity', async () => {
  const kem = await kemFor(1);
  const packet = await sealPayload({ identity, plaintext, passphrase, kemPublicKey: kem.publicKey });
  await rejects(openPayload({ identity: 'k51other', packet, passphrase, kemSecretKey: kem.secretKey }), WrongPassphraseError);
});

test('rejects a tampered packet header and body', async () => {
  const kem = await kemFor(1);
  const packet = await sealPayload({ identity, plaintext, passphrase, kemPublicKey: kem.publicKey });
  for (const index of [5, packet.length - 1]) {
    const tampered = packet.slice();
    tampered[index] ^= 0x01;
    await rejects(openPayload({ identity, packet: tampered, passphrase, kemSecretKey: kem.secretKey }), WrongPassphraseError);
  }
});

test('rejects unknown packet versions', async () => {
  const kem = await kemFor(1);
  const packet = await sealPayload({ identity, plaintext, passphrase, kemPublicKey: kem.publicKey });
  packet[0] = 2;
  await rejects(openPayload({ identity, packet, passphrase, kemSecretKey: kem.secretKey }), CorruptPacketError);
});

test('reports a truncated packet as corrupt, not as a wrong passphrase', async () => {
  const kem = await kemFor(1);
  const packet = await sealPayload({ identity, plaintext, passphrase, kemPublicKey: kem.publicKey });
  await rejects(openPayload({ identity, packet: packet.slice(0, 100), passphrase, kemSecretKey: kem.secretKey }), CorruptPacketError);
});

test('derives the KEM key pair from the same root deterministically', async () => {
  const root = await deriveVaultRoot(new Uint8Array(64).fill(1));
  const a = await deriveKemKeyPair(root);
  const b = await deriveKemKeyPair(root);
  deepStrictEqual(a.publicKey, b.publicKey);
});
