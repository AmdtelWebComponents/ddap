import { test } from 'node:test';
import { deepStrictEqual, ok, rejects, strictEqual, throws } from 'node:assert/strict';
import {
  describeStorage,
  defaultStorageSettings,
  normalizeStorageSettings,
  readStorageSettings,
  STORAGE_SETTINGS_KEY,
  storageConfigFrom,
  writeStorageSettings,
} from '../src/lib/storage-settings.js';
import { canWriteAnyway, writeBlockedReason } from '../src/lib/vault-sync.js';
import { createMemoryVaultCache } from '../src/lib/vault-cache.js';
import { VaultStorageService } from '../src/lib/vault-storage-service.js';
import { VaultNotFoundError, VaultPublishError, WrongPassphraseError } from '../src/lib/vault-errors.js';
import { createFakeWallet } from './support/fake-wallet.js';
import { createFakeNetwork } from './support/fake-network.js';
import { createFakeR2 } from './support/fake-r2.js';

const passphrase = 'correct horse battery';
const vault = { profile: { displayName: 'Ada Example', avatarUrl: '', bio: 'Synthetic' } };
const ENDPOINT = 'https://acct123.r2.cloudflarestorage.com';

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
  };
}

function r2Settings(overrides = {}) {
  return {
    backend: 'r2',
    r2: { endpoint: ENDPOINT, region: 'auto', bucket: 'closeby-vaults', accessKeyId: 'AKIDTEST', secretAccessKey: 'SECRETTEST', ...overrides },
  };
}

function serviceFor(wallet, network, { settings, cache, r2 } = {}) {
  const service = new VaultStorageService({
    signer: wallet,
    pointers: network.pointers,
    ipfs: network.ipfs,
    cache: cache ?? createMemoryVaultCache(),
    retryDelaysMs: [],
  });
  if (settings) service.configureStorage(storageConfigFrom(settings, { fetchFn: r2?.fetchFn }));
  return service;
}

test('defaults to R2 with the auto region when nothing is saved or the saved value is corrupt', () => {
  deepStrictEqual(readStorageSettings(memoryStorage()), defaultStorageSettings());
  strictEqual(defaultStorageSettings().backend, 'r2');
  strictEqual(defaultStorageSettings().r2.region, 'auto');
  deepStrictEqual(readStorageSettings(memoryStorage({ [STORAGE_SETTINGS_KEY]: '{not json' })), defaultStorageSettings());
  strictEqual(readStorageSettings(memoryStorage({ [STORAGE_SETTINGS_KEY]: JSON.stringify({ backend: 'bogus' }) })).backend, 'r2');
});

test('settings round-trip through storage', () => {
  const storage = memoryStorage();
  const settings = r2Settings();
  writeStorageSettings(settings, storage);
  deepStrictEqual(readStorageSettings(storage), settings);
});

test('a blank secret keeps the saved one; an unchanged form does not wipe keys', () => {
  const current = r2Settings();
  const next = normalizeStorageSettings({ backend: 'r2', r2: { endpoint: ENDPOINT, bucket: 'closeby-vaults', accessKeyId: 'AKIDTEST', secretAccessKey: '' } }, current);
  strictEqual(next.r2.secretAccessKey, 'SECRETTEST');
  strictEqual(next.r2.region, 'auto');
});

test('validation rejects a bad R2 endpoint or bucket, but an ipfs choice may leave R2 incomplete', () => {
  const base = { backend: 'r2', r2: { endpoint: ENDPOINT, bucket: 'closeby-vaults', accessKeyId: 'a', secretAccessKey: 's' } };
  throws(() => normalizeStorageSettings({ ...base, r2: { ...base.r2, endpoint: 'http://acct.example' } }), /https/);
  throws(() => normalizeStorageSettings({ ...base, r2: { ...base.r2, endpoint: `${ENDPOINT}/bucket` } }), /account host/);
  throws(() => normalizeStorageSettings({ ...base, r2: { ...base.r2, endpoint: 'https://example.com' } }), /r2\.cloudflarestorage/);
  throws(() => normalizeStorageSettings({ ...base, r2: { ...base.r2, bucket: 'Bad_Bucket' } }), /bucket/);
  throws(() => normalizeStorageSettings({ ...base, r2: { ...base.r2, accessKeyId: '' } }), /access key/);
  strictEqual(normalizeStorageSettings({ backend: 'ipfs', r2: { endpoint: '', bucket: '' } }).backend, 'ipfs');
  throws(() => normalizeStorageSettings({ backend: 'nope' }), /storage backend/);
});

test('describeStorage names the backend and never includes secrets', () => {
  const ready = describeStorage(r2Settings());
  deepStrictEqual(ready, { backend: 'r2', label: 'Cloudflare R2', ready: true, reason: '' });
  ok(!JSON.stringify(ready).includes('SECRETTEST'));
  const incomplete = describeStorage(r2Settings({ secretAccessKey: '' }));
  strictEqual(incomplete.ready, false);
  ok(incomplete.reason);
  strictEqual(describeStorage({ backend: 'local-only', r2: defaultStorageSettings().r2 }).label, 'Local only');
});

test('storageConfigFrom gives R2 a store only when every field is present', () => {
  strictEqual(storageConfigFrom(r2Settings({ secretAccessKey: '' })).objectStore, null);
  const config = storageConfigFrom(r2Settings());
  strictEqual(config.backend, 'r2');
  strictEqual(config.objectStore.id, 'r2');
});

test('with a configured R2 store, a publish lands in R2 and resolves on a fresh device', async () => {
  const wallet = createFakeWallet(1);
  const network = createFakeNetwork();
  const r2 = createFakeR2();
  const settings = r2Settings();

  const published = await serviceFor(wallet, network, { settings, r2 }).encryptAndPublish(vault, wallet.address, passphrase);
  strictEqual(published.storage, 'r2');
  strictEqual(published.published, true);
  ok(r2.requests.some((request) => request.method === 'PUT'), 'expected an R2 upload');

  const resolved = await serviceFor(createFakeWallet(1), network, { settings, r2 }).resolveAndDecrypt(wallet.address, passphrase);
  strictEqual(resolved.vault.profile.displayName, 'Ada Example');
});

test('choosing R2 without a complete setup refuses the save instead of falling back to IPFS', async () => {
  const wallet = createFakeWallet(1);
  const network = createFakeNetwork();
  const settings = r2Settings({ secretAccessKey: '' });
  await rejects(
    serviceFor(wallet, network, { settings }).encryptAndPublish(vault, wallet.address, passphrase),
    (error) => error instanceof VaultPublishError && /not set up/.test(error.message),
  );
  strictEqual(network.events().length, 0);
});

test('local-only saves keep the device copy, publish no pointer, and make no R2 requests', async () => {
  const wallet = createFakeWallet(1);
  const network = createFakeNetwork();
  const r2 = createFakeR2();
  const cache = createMemoryVaultCache();
  const service = serviceFor(wallet, network, { settings: { backend: 'local-only', r2: defaultStorageSettings().r2 }, cache, r2 });
  const before = network.events().length;

  const result = await service.encryptAndPublish(vault, wallet.address, passphrase);
  strictEqual(result.published, false);
  strictEqual(network.events().length, before);
  strictEqual(r2.requests.length, 0);
  strictEqual(await service.hasLocalCopy(wallet.address), true);
});

test('local-only saves do not block the write lock, but R2 writes are blocked while sync is local-only', () => {
  ok(!writeBlockedReason({ syncState: 'local-only', pendingWrite: false, storageBackend: 'local-only' }));
  ok(writeBlockedReason({ syncState: 'local-only', pendingWrite: false, storageBackend: 'r2' }));
  strictEqual(canWriteAnyway({ syncState: 'local-only', hasLocalCopy: true, storageBackend: 'local-only' }), false);
});

test('export and import round-trip the encrypted device copy with the passphrase only', async () => {
  const wallet = createFakeWallet(1);
  const network = createFakeNetwork();
  const source = serviceFor(wallet, network, { settings: { backend: 'local-only', r2: defaultStorageSettings().r2 } });
  await source.encryptAndPublish(vault, wallet.address, passphrase);

  const text = JSON.stringify(await source.exportVault(wallet.address));
  ok(!text.includes('Ada Example'), 'backup must not contain plaintext profile data');

  const fresh = serviceFor(createFakeWallet(1), network);
  const { vault: restored } = await fresh.openExport(wallet.address, passphrase, text);
  strictEqual(restored.profile.displayName, 'Ada Example');
});

test('a backup opens only with the right passphrase and the right wallet address', async () => {
  const wallet = createFakeWallet(1);
  const network = createFakeNetwork();
  const source = serviceFor(wallet, network, { settings: { backend: 'local-only', r2: defaultStorageSettings().r2 } });
  await source.encryptAndPublish(vault, wallet.address, passphrase);
  const text = JSON.stringify(await source.exportVault(wallet.address));

  await rejects(serviceFor(createFakeWallet(1), network).openExport(wallet.address, 'wrong passphrase value', text), WrongPassphraseError);
  await rejects(serviceFor(createFakeWallet(2), network).openExport(createFakeWallet(2).address, passphrase, text), /different wallet address/);
});

test('exporting with no device copy is refused and needs no passphrase', async () => {
  const wallet = createFakeWallet(1);
  await rejects(serviceFor(wallet, createFakeNetwork()).exportVault(wallet.address), VaultNotFoundError);
});
