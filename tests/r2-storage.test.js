import { test } from 'node:test';
import { ok, rejects, strictEqual, throws } from 'node:assert/strict';
import { createR2Store } from '../src/lib/r2-store.js';
import { createMemoryVaultCache } from '../src/lib/vault-cache.js';
import { POINTER_VERSION } from '../src/lib/nostr-pointer.js';
import { VaultStorageService } from '../src/lib/vault-storage-service.js';
import { VaultDataNotFoundError, VaultPublishError, VaultUnavailableError } from '../src/lib/vault-errors.js';
import { createFakeWallet } from './support/fake-wallet.js';
import { createFakeNetwork } from './support/fake-network.js';
import { createFakeR2 } from './support/fake-r2.js';

const ENDPOINT = 'https://acct123.r2.cloudflarestorage.com';
const passphrase = 'correct horse battery';
const vault = { profile: { displayName: 'Ada Example', avatarUrl: '', bio: 'Synthetic' } };

function storeFor(r2) {
  return createR2Store({ endpoint: ENDPOINT, bucket: 'closeby-vaults', accessKeyId: 'AKIDTEST', secretAccessKey: 'SECRETTEST', fetchFn: r2.fetchFn });
}

function serviceFor(wallet, network, { r2, cache } = {}) {
  return new VaultStorageService({
    signer: wallet,
    pointers: network.pointers,
    ipfs: network.ipfs,
    objectStore: r2 ? storeFor(r2) : null,
    cache: cache ?? createMemoryVaultCache(),
    retryDelaysMs: [],
  });
}

test('R2 put returns a content-addressed key and get returns the same bytes', async () => {
  const r2 = createFakeR2();
  const store = storeFor(r2);
  const bytes = new Uint8Array([1, 2, 3, 4]);
  const key = await store.put(bytes);
  ok(/^vaults\/[0-9a-f]{64}\.bin$/.test(key), `unexpected key ${key}`);
  strictEqual(await store.put(bytes), key, 'the same packet maps to the same key');
  strictEqual(Buffer.from(await store.get(key)).toString('hex'), '01020304');
});

test('R2 requests are SigV4-signed for the auto region and the bucket path', async () => {
  const r2 = createFakeR2();
  await storeFor(r2).put(new Uint8Array([9]));
  const [request] = r2.requests;
  strictEqual(request.method, 'PUT');
  ok(request.url.startsWith(`${ENDPOINT}/closeby-vaults/vaults/`), request.url);
  ok(request.authorization.includes('Credential=AKIDTEST/'), request.authorization);
  ok(request.authorization.includes('/auto/s3/aws4_request'), request.authorization);
});

test('R2 reports a missing object as not found and a rejected upload with its status', async () => {
  const r2 = createFakeR2();
  const store = storeFor(r2);
  await rejects(store.get('vaults/' + 'a'.repeat(64) + '.bin'), VaultDataNotFoundError);
  r2.setRejectWrites(true);
  await rejects(store.put(new Uint8Array([1])), (error) => error instanceof VaultPublishError && /HTTP 403/.test(error.message));
});

test('R2 refuses an endpoint that is not https and rejects a locator outside the vault prefix', async () => {
  throws(() => createR2Store({ endpoint: 'http://acct.example', bucket: 'b', accessKeyId: 'a', secretAccessKey: 's' }), /https/);
  const store = storeFor(createFakeR2());
  await rejects(store.get('../other'), VaultDataNotFoundError);
});

test('R2 refuses a host outside Cloudflare R2 and any locator that is not a content-addressed vault object', async () => {
  throws(() => createR2Store({ endpoint: 'https://example.com', bucket: 'b', accessKeyId: 'a', secretAccessKey: 's' }), /r2\.cloudflarestorage/);
  const store = storeFor(createFakeR2());
  await rejects(store.get('vaults/notes.txt'), VaultDataNotFoundError);
  await rejects(store.get('vaults/../x.bin'), VaultDataNotFoundError);
});

test('a vault published to R2 is resolved on a fresh device through the pointer', async () => {
  const wallet = createFakeWallet(1);
  const network = createFakeNetwork();
  const r2 = createFakeR2();
  const published = await serviceFor(wallet, network, { r2 }).encryptAndPublish(vault, wallet.address, passphrase);

  strictEqual(published.storage, 'r2');
  strictEqual(published.cid, null);
  strictEqual(network.events().at(-1).content, JSON.stringify({ storage: 'r2', locator: published.locator, version: POINTER_VERSION }));

  const resolved = await serviceFor(createFakeWallet(1), network, { r2 }).resolveAndDecrypt(wallet.address, passphrase);
  strictEqual(resolved.source, 'nostr-ipfs');
  strictEqual(resolved.trusted, true);
  strictEqual(resolved.vault.profile.displayName, 'Ada Example');
});

test('an R2 vault stays readable from the device copy when R2 is unreachable', async () => {
  const wallet = createFakeWallet(1);
  const network = createFakeNetwork();
  const r2 = createFakeR2();
  const cache = createMemoryVaultCache();
  await serviceFor(wallet, network, { r2, cache }).encryptAndPublish(vault, wallet.address, passphrase);

  const offlineStore = { id: 'r2', put: async () => { throw new VaultPublishError('offline'); }, get: async () => { throw new VaultUnavailableError('offline'); } };
  const service = new VaultStorageService({ signer: wallet, pointers: network.pointers, ipfs: network.ipfs, objectStore: offlineStore, cache, retryDelaysMs: [] });
  const resolved = await service.resolveAndDecrypt(wallet.address, passphrase);
  strictEqual(resolved.source, 'local-cache');
  strictEqual(resolved.trusted, false);
});

test('a device without R2 configured cannot open an R2 vault and reports why', async () => {
  const wallet = createFakeWallet(1);
  const network = createFakeNetwork();
  await serviceFor(wallet, network, { r2: createFakeR2() }).encryptAndPublish(vault, wallet.address, passphrase);
  await rejects(serviceFor(createFakeWallet(1), network).resolveAndDecrypt(wallet.address, passphrase), (error) => error instanceof VaultDataNotFoundError && /stored in r2/.test(error.message));
});
