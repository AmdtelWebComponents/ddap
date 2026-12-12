import { test } from 'node:test';
import { deepStrictEqual, ok, rejects, strictEqual } from 'node:assert/strict';
import { createMemoryVaultCache } from '../src/lib/vault-cache.js';
import { VaultUnavailableError } from '../src/lib/vault-errors.js';
import { VaultStorageService } from '../src/lib/vault-storage-service.js';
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

test('readLocal returns null when this device has no copy', async () => {
  const wallet = createFakeWallet(1);
  const local = await serviceFor(wallet, createFakeNetwork()).readLocal(wallet.address, passphrase);
  strictEqual(local, null);
});

test('readLocal opens the local copy without network access', async () => {
  const wallet = createFakeWallet(1);
  const network = createFakeNetwork();
  const cache = createMemoryVaultCache();
  await serviceFor(wallet, network, { cache }).encryptAndPublish(vault, wallet.address, passphrase);
  network.setOffline(true);

  const local = await serviceFor(createFakeWallet(1), network, { cache }).readLocal(wallet.address, passphrase);
  strictEqual(local.source, 'local-cache');
  strictEqual(local.trusted, false);
  strictEqual(local.pending, false);
  strictEqual(local.revision, 1);
  strictEqual(local.vault.profile.displayName, 'Ada Example');
});

test('reports step states in order for a local read and a network reconcile', async () => {
  const wallet = createFakeWallet(1);
  const network = createFakeNetwork();
  const cache = createMemoryVaultCache();
  await serviceFor(wallet, network, { cache }).encryptAndPublish(vault, wallet.address, passphrase);

  const localSteps = [];
  await serviceFor(createFakeWallet(1), network, { cache }).readLocal(wallet.address, passphrase, {
    onStep: (id, state) => localSteps.push([id, state]),
  });
  deepStrictEqual(localSteps, [['keys', 'pending'], ['keys', 'success'], ['local', 'pending'], ['local', 'success']]);

  const remoteSteps = [];
  await serviceFor(createFakeWallet(1), network).reconcile(wallet.address, passphrase, {
    onStep: (id, state) => remoteSteps.push([id, state]),
  });
  deepStrictEqual(remoteSteps, [
    ['keys', 'pending'], ['keys', 'success'],
    ['pointer', 'pending'], ['pointer', 'success'],
    ['blob', 'pending'], ['blob', 'success'],
    ['decrypt', 'pending'], ['decrypt', 'success'],
  ]);
});

test('reconcile reports none when neither device has a vault', async () => {
  const wallet = createFakeWallet(3);
  const result = await serviceFor(wallet, createFakeNetwork()).reconcile(wallet.address, passphrase);
  strictEqual(result.state, 'none');
});

test('reconcile adopts a newer network revision written by another device', async () => {
  const wallet = createFakeWallet(1);
  const network = createFakeNetwork();
  const cache = createMemoryVaultCache();
  await serviceFor(wallet, network, { cache }).encryptAndPublish(vault, wallet.address, passphrase);
  await serviceFor(createFakeWallet(1), network).encryptAndPublish({ profile: { displayName: 'Ada v2' } }, wallet.address, passphrase);

  const result = await serviceFor(createFakeWallet(1), network, { cache }).reconcile(wallet.address, passphrase);
  strictEqual(result.state, 'remote-newer');
  strictEqual(result.vault.profile.displayName, 'Ada v2');
  const local = await serviceFor(createFakeWallet(1), network, { cache }).readLocal(wallet.address, passphrase);
  strictEqual(local.vault.profile.displayName, 'Ada v2');
});

test('reconcile keeps a newer local revision when the network copy lags', async () => {
  const wallet = createFakeWallet(1);
  const network = createFakeNetwork();
  const cache = createMemoryVaultCache();
  const service = serviceFor(wallet, network, { cache });
  await service.encryptAndPublish(vault, wallet.address, passphrase);
  const laggingSnapshot = network.snapshot();
  await service.encryptAndPublish({ profile: { displayName: 'Ada v2' } }, wallet.address, passphrase);
  network.restore(laggingSnapshot);

  const result = await service.reconcile(wallet.address, passphrase);
  strictEqual(result.state, 'local-ahead');
  strictEqual(result.vault, undefined);
  strictEqual(result.revision, 2);
});

test('a tombstone clears the local copy and reports tombstoned', async () => {
  const wallet = createFakeWallet(1);
  const network = createFakeNetwork();
  const cache = createMemoryVaultCache();
  await serviceFor(wallet, network, { cache }).encryptAndPublish(vault, wallet.address, passphrase);
  await serviceFor(createFakeWallet(1), network).deleteVault(wallet.address);

  const result = await serviceFor(createFakeWallet(1), network, { cache }).reconcile(wallet.address, passphrase);
  strictEqual(result.state, 'tombstoned');
  strictEqual(await serviceFor(createFakeWallet(1), network, { cache }).readLocal(wallet.address, passphrase), null);
});

test('an undecryptable network copy keeps the local copy and reports unreadable', async () => {
  const wallet = createFakeWallet(1);
  const network = createFakeNetwork();
  const cache = createMemoryVaultCache();
  const service = serviceFor(wallet, network, { cache });
  await service.encryptAndPublish(vault, wallet.address, passphrase);
  await serviceFor(createFakeWallet(1), network).encryptAndPublish(
    { profile: { displayName: 'Other' } },
    wallet.address,
    'another passphrase here',
    { force: true },
  );

  const result = await service.reconcile(wallet.address, passphrase);
  strictEqual(result.state, 'unreadable');
  const local = await service.readLocal(wallet.address, passphrase);
  strictEqual(local.vault.profile.displayName, 'Ada Example');
});

test('reconcile without a local copy throws when relays are unreachable', async () => {
  const wallet = createFakeWallet(1);
  const network = createFakeNetwork();
  network.setOffline(true);
  await rejects(serviceFor(wallet, network).reconcile(wallet.address, passphrase), VaultUnavailableError);
});

test('reconcile with a local copy reports local-only when relays are unreachable', async () => {
  const wallet = createFakeWallet(1);
  const network = createFakeNetwork();
  const service = serviceFor(wallet, network, { cache: createMemoryVaultCache() });
  await service.encryptAndPublish(vault, wallet.address, passphrase);
  network.setOffline(true);
  const result = await service.reconcile(wallet.address, passphrase);
  strictEqual(result.state, 'local-only');
  strictEqual(result.pending, false);
});

test('a pending local write is not published during reconcile', async () => {
  const wallet = createFakeWallet(1);
  const network = createFakeNetwork();
  const service = serviceFor(wallet, network, { cache: createMemoryVaultCache() });
  network.setRejectWrites(true);
  await rejects(service.encryptAndPublish(vault, wallet.address, passphrase), VaultUnavailableError);
  network.setRejectWrites(false);

  const result = await service.reconcile(wallet.address, passphrase);
  strictEqual(result.state, 'local-only');
  strictEqual(result.pending, true);
  strictEqual(network.events().length, 0);
});

test('a missing pointer keeps a confirmed device copy instead of deleting it', async () => {
  const wallet = createFakeWallet(1);
  const network = createFakeNetwork();
  const cache = createMemoryVaultCache();
  const service = serviceFor(wallet, network, { cache });
  await service.encryptAndPublish(vault, wallet.address, passphrase);
  await serviceFor(createFakeWallet(1), network).reconcile(wallet.address, passphrase);
  network.restore([]);

  const result = await service.reconcile(wallet.address, passphrase);
  strictEqual(result.state, 'local-only');
  strictEqual(result.pending, false);
  const local = await service.readLocal(wallet.address, passphrase);
  strictEqual(local.vault.profile.displayName, 'Ada Example');
});

test('a forced write is kept locally while offline and published by the next successful reconcile', async () => {
  const wallet = createFakeWallet(1);
  const network = createFakeNetwork();
  const cache = createMemoryVaultCache();
  const service = serviceFor(wallet, network, { cache });
  await service.encryptAndPublish(vault, wallet.address, passphrase);

  network.setOffline(true);
  await rejects(service.encryptAndPublish({ profile: { displayName: 'Ada forced' } }, wallet.address, passphrase, { force: true }), VaultUnavailableError);
  const offline = await service.reconcile(wallet.address, passphrase);
  strictEqual(offline.state, 'local-only');
  strictEqual(offline.pending, true);

  network.setOffline(false);
  const result = await service.reconcile(wallet.address, passphrase);
  strictEqual(result.state, 'synced');
  strictEqual(result.published, true);
  const resolved = await serviceFor(createFakeWallet(1), network).resolveAndDecrypt(wallet.address, passphrase);
  strictEqual(resolved.vault.profile.displayName, 'Ada forced');
  ok(!(await service.readLocal(wallet.address, passphrase)).pending);
});
