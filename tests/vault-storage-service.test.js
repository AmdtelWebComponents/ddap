import { test } from 'node:test';
import { ok, rejects, strictEqual } from 'node:assert/strict';
import { finalizeEvent, generateSecretKey, verifyEvent } from 'nostr-tools';
import { bech32FromAddress, bytesFromHex, challengePayloadHex, verifyChallengeSignature } from '../src/lib/cardano-auth.js';
import { decodeCbor } from '../src/lib/cbor.js';
import { createIpfsStore } from '../src/lib/ipfs-transport.js';
import { POINTER_D_TAG, POINTER_KIND, POINTER_VERSION } from '../src/lib/nostr-pointer.js';
import { VaultStorageService } from '../src/lib/vault-storage-service.js';
import { deriveNostrKeys, deriveVaultRoot } from '../src/lib/vault-keys.js';
import { VaultDataNotFoundError, VaultNotFoundError, VaultPublishError, VaultUnavailableError } from '../src/lib/vault-errors.js';
import { createFakeWallet } from './support/fake-wallet.js';
import { createFakeNetwork } from './support/fake-network.js';

const passphrase = 'correct horse battery';
const vault = { profile: { displayName: 'Ada Example', avatarUrl: '', bio: 'Synthetic' } };

function serviceFor(wallet, network, options = {}) {
  return new VaultStorageService({
    signer: wallet,
    pointers: network.pointers,
    ipfs: network.ipfs,
    retryDelaysMs: [],
    ...options,
  });
}

// Mirrors the service derivation so tests can check the npub and event author.
async function npubFor(wallet) {
  const bech32 = bech32FromAddress(wallet.address);
  const message = `Closeby vault key v1\nAddress: ${bech32}`;
  const signature = await wallet.signData(bech32, challengePayloadHex(message));
  verifyChallengeSignature({ address: wallet.address, message, expiresAt: Infinity, signature });
  const root = await deriveVaultRoot(decodeCbor(bytesFromHex(signature.signature))[3]);
  return (await deriveNostrKeys(root)).publicKey;
}

test('publishes an encrypted vault and resolves it on a fresh device with the same wallet', async () => {
  const wallet = createFakeWallet(1);
  const network = createFakeNetwork();
  const published = await serviceFor(wallet, network).encryptAndPublish(vault, wallet.address, passphrase);
  strictEqual(published.revision, 1);

  const resolved = await serviceFor(createFakeWallet(1), network).resolveAndDecrypt(wallet.address, passphrase);
  strictEqual(resolved.source, 'nostr-ipfs');
  strictEqual(resolved.trusted, true);
  strictEqual(resolved.cid, published.cid);
  strictEqual(JSON.stringify(resolved.vault), JSON.stringify(vault));
});

test('publishes a Nostr pointer signed by the derived npub with only the CID and version', async () => {
  const wallet = createFakeWallet(1);
  const network = createFakeNetwork();
  const published = await serviceFor(wallet, network).encryptAndPublish(vault, wallet.address, passphrase);

  const [event] = network.events();
  strictEqual(event.kind, POINTER_KIND);
  strictEqual(event.pubkey, await npubFor(wallet));
  strictEqual(event.pubkey, published.npub);
  ok(verifyEvent(event));
  ok(event.tags.some(([name, value]) => name === 'd' && value === POINTER_D_TAG));
  strictEqual(event.content, JSON.stringify({ cid: published.cid, version: POINTER_VERSION }));
});

test('never stores plaintext profile data on IPFS or in the event', async () => {
  const wallet = createFakeWallet(1);
  const network = createFakeNetwork();
  const published = await serviceFor(wallet, network).encryptAndPublish(vault, wallet.address, passphrase);
  ok(!Buffer.from(network.blob(published.cid)).includes(Buffer.from('Ada Example')));
  ok(!network.events()[0].content.includes('Ada'));
});

test('increments the revision on each publish', async () => {
  const wallet = createFakeWallet(1);
  const network = createFakeNetwork();
  const service = serviceFor(wallet, network);
  await service.encryptAndPublish(vault, wallet.address, passphrase);
  const second = await service.encryptAndPublish({ profile: { displayName: 'Ada v2' } }, wallet.address, passphrase);
  strictEqual(second.revision, 2);
  const resolved = await serviceFor(createFakeWallet(1), network).resolveAndDecrypt(wallet.address, passphrase);
  strictEqual(resolved.vault.profile.displayName, 'Ada v2');
  strictEqual(network.events().length, 1);
});

test('reports "No vault found for this wallet." when no Nostr event exists', async () => {
  const wallet = createFakeWallet(3);
  await rejects(serviceFor(wallet, createFakeNetwork()).resolveAndDecrypt(wallet.address, passphrase), (error) => {
    ok(error instanceof VaultNotFoundError);
    strictEqual(error.message, 'No vault found for this wallet.');
    return true;
  });
});

test('retries not-found lookups before giving up', async () => {
  const network = createFakeNetwork();
  let attempts = 0;
  const pointers = {
    fetchLatestPointer: async (publicKey) => { attempts += 1; return network.pointers.fetchLatestPointer(publicKey); },
  };
  const wallet = createFakeWallet(3);
  const service = new VaultStorageService({ signer: wallet, pointers, ipfs: network.ipfs, retryDelaysMs: [0, 0] });
  await rejects(service.resolveAndDecrypt(wallet.address, passphrase), VaultNotFoundError);
  strictEqual(attempts, 3);
});

test('reports "Vault data not found on IPFS." when the pointed-to CID cannot be fetched', async () => {
  const wallet = createFakeWallet(1);
  const network = createFakeNetwork();
  const published = await serviceFor(wallet, network).encryptAndPublish(vault, wallet.address, passphrase);
  network.dropBlob(published.cid);
  await rejects(serviceFor(createFakeWallet(1), network).resolveAndDecrypt(wallet.address, passphrase), (error) => {
    ok(error instanceof VaultDataNotFoundError);
    strictEqual(error.message, 'Vault data not found on IPFS.');
    return true;
  });
});

test('rejects the wrong passphrase on resolve', async () => {
  const wallet = createFakeWallet(1);
  const network = createFakeNetwork();
  await serviceFor(wallet, network).encryptAndPublish(vault, wallet.address, passphrase);
  await rejects(serviceFor(createFakeWallet(1), network).resolveAndDecrypt(wallet.address, 'wrong passphrase here'), /Could not open the vault/);
});

test('refuses to overwrite an existing vault with a different passphrase', async () => {
  const wallet = createFakeWallet(1);
  const network = createFakeNetwork();
  await serviceFor(wallet, network).encryptAndPublish(vault, wallet.address, passphrase);
  await rejects(
    serviceFor(createFakeWallet(1), network).encryptAndPublish(vault, wallet.address, 'another passphrase here'),
    /cannot open/,
  );
  const resolved = await serviceFor(createFakeWallet(1), network).resolveAndDecrypt(wallet.address, passphrase);
  strictEqual(resolved.revision, 1);
});

test('ignores forged pointer events from other keys', async () => {
  const wallet = createFakeWallet(1);
  const network = createFakeNetwork();
  await serviceFor(wallet, network).encryptAndPublish(vault, wallet.address, passphrase);
  const attacker = generateSecretKey();
  network.injectEvent(finalizeEvent({
    kind: POINTER_KIND,
    created_at: Math.floor(Date.now() / 1000) + 100,
    tags: [['d', POINTER_D_TAG]],
    content: JSON.stringify({ cid: 'bafyattacker', version: POINTER_VERSION }),
  }, attacker));
  const resolved = await serviceFor(createFakeWallet(1), network).resolveAndDecrypt(wallet.address, passphrase);
  strictEqual(resolved.vault.profile.displayName, 'Ada Example');
});

test('reports a clear error when no relay is reachable and there is no local copy', async () => {
  const wallet = createFakeWallet(1);
  const network = createFakeNetwork();
  network.setOffline(true);
  await rejects(serviceFor(wallet, network).resolveAndDecrypt(wallet.address, passphrase), VaultUnavailableError);
});

test('falls back to the local copy, marked untrusted, when the network is unavailable', async () => {
  const wallet = createFakeWallet(1);
  const network = createFakeNetwork();
  const service = serviceFor(wallet, network);
  await service.encryptAndPublish(vault, wallet.address, passphrase);
  network.setOffline(true);
  const resolved = await service.resolveAndDecrypt(wallet.address, passphrase);
  strictEqual(resolved.source, 'local-cache');
  strictEqual(resolved.trusted, false);
  strictEqual(resolved.vault.profile.displayName, 'Ada Example');
});

test('keeps a newer local revision while the relay copy lags behind', async () => {
  const wallet = createFakeWallet(1);
  const network = createFakeNetwork();
  const service = serviceFor(wallet, network);
  await service.encryptAndPublish(vault, wallet.address, passphrase);
  const laggingSnapshot = network.snapshot();
  await service.encryptAndPublish({ profile: { displayName: 'Ada v2' } }, wallet.address, passphrase);
  network.restore(laggingSnapshot);

  const resolved = await service.resolveAndDecrypt(wallet.address, passphrase);
  strictEqual(resolved.vault.profile.displayName, 'Ada v2');
  strictEqual(resolved.trusted, false);
});

test('keeps the encrypted copy locally when the relay rejects the pointer', async () => {
  const wallet = createFakeWallet(1);
  const network = createFakeNetwork();
  const service = serviceFor(wallet, network);
  network.setRejectWrites(true);
  await rejects(service.encryptAndPublish(vault, wallet.address, passphrase), VaultPublishError);
  network.setRejectWrites(false);
  const resolved = await service.resolveAndDecrypt(wallet.address, passphrase);
  strictEqual(resolved.source, 'local-cache');
  strictEqual(resolved.trusted, false);
});

test('reports that IPFS upload is not configured without an API URL', async () => {
  await rejects(createIpfsStore({ client: null }).add(new Uint8Array(1)), /No IPFS node is configured/);
});

test('rejects short passphrases before deriving keys', async () => {
  const wallet = createFakeWallet(1);
  await rejects(serviceFor(wallet, createFakeNetwork()).encryptAndPublish(vault, wallet.address, 'short'), /at least 12 characters/);
});
