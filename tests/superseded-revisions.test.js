import { test } from 'node:test';
import { deepStrictEqual, ok, rejects, strictEqual } from 'node:assert/strict';
import { createR2Store } from '../src/lib/r2-store.js';
import { createMemoryVaultCache } from '../src/lib/vault-cache.js';
import { VaultStorageService } from '../src/lib/vault-storage-service.js';
import { createFakeWallet } from './support/fake-wallet.js';
import { createFakeNetwork } from './support/fake-network.js';
import { createFakeR2 } from './support/fake-r2.js';

const ENDPOINT = 'https://acct123.r2.cloudflarestorage.com';
const passphrase = 'correct horse battery';
const vault = (bio) => ({ profile: { displayName: 'Ada Example', avatarUrl: '', bio } });
const r2Url = (key) => `${ENDPOINT}/closeby-vaults/${key}`;

function r2Service(wallet, network, r2) {
  const objectStore = createR2Store({ endpoint: ENDPOINT, bucket: 'closeby-vaults', accessKeyId: 'AKIDTEST', secretAccessKey: 'SECRETTEST', fetchFn: r2.fetchFn });
  return new VaultStorageService({ signer: wallet, pointers: network.pointers, ipfs: network.ipfs, objectStore, cache: createMemoryVaultCache(), retryDelaysMs: [] });
}

test('a successful R2 save deletes the superseded object and keeps the new one readable', async () => {
  const wallet = createFakeWallet(1);
  const network = createFakeNetwork();
  const r2 = createFakeR2();
  const service = r2Service(wallet, network, r2);
  const first = await service.encryptAndPublish(vault('First'), wallet.address, passphrase);
  const second = await service.encryptAndPublish(vault('Second'), wallet.address, passphrase);

  strictEqual(r2.objects.has(r2Url(first.locator)), false);
  ok(r2.objects.has(r2Url(second.locator)));
  const resolved = await r2Service(createFakeWallet(1), network, r2).resolveAndDecrypt(wallet.address, passphrase);
  strictEqual(resolved.vault.profile.bio, 'Second');
});

test('a failed R2 delete does not fail the save or the new pointer', async () => {
  const wallet = createFakeWallet(1);
  const network = createFakeNetwork();
  const r2 = createFakeR2();
  const refusesDelete = {
    fetchFn: async (request) => (request.method === 'DELETE' ? new Response(null, { status: 500 }) : r2.fetchFn(request)),
    objects: r2.objects,
  };
  const service = r2Service(wallet, network, refusesDelete);
  await service.encryptAndPublish(vault('First'), wallet.address, passphrase);
  const second = await service.encryptAndPublish(vault('Second'), wallet.address, passphrase);

  strictEqual(second.published, true);
  const resolved = await r2Service(createFakeWallet(1), network, r2).resolveAndDecrypt(wallet.address, passphrase);
  strictEqual(resolved.vault.profile.bio, 'Second');
});

test('deleting an R2 vault removes its current object', async () => {
  const wallet = createFakeWallet(1);
  const network = createFakeNetwork();
  const r2 = createFakeR2();
  const service = r2Service(wallet, network, r2);
  const published = await service.encryptAndPublish(vault('First'), wallet.address, passphrase);
  await service.deleteVault(wallet.address);

  strictEqual(r2.objects.has(r2Url(published.locator)), false);
});

test('a successful IPFS save unpins the superseded CID from the node and pinning services', async () => {
  const wallet = createFakeWallet(1);
  const network = createFakeNetwork();
  const unpinned = [];
  const pinner = {
    pin: async () => ({ state: 'pinned', services: [] }),
    unpin: async (cid) => {
      unpinned.push(cid);
      return { state: 'removed', services: [] };
    },
  };
  const service = new VaultStorageService({ signer: wallet, pointers: network.pointers, ipfs: network.ipfs, pinner, cache: createMemoryVaultCache(), retryDelaysMs: [] });
  const first = await service.encryptAndPublish(vault('First'), wallet.address, passphrase);
  const second = await service.encryptAndPublish(vault('Second'), wallet.address, passphrase);

  deepStrictEqual(unpinned, [first.locator]);
  ok(second.locator !== first.locator);
});
