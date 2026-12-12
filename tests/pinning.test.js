import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clearPinConfig, normalizePinEndpoint, readPinConfig, writePinConfig } from '../src/lib/pin-settings.js';
import { createPinningClient, createRemotePinner, describePinState, PinServiceError } from '../src/lib/pinning-service.js';
import { VaultStorageService } from '../src/lib/vault-storage-service.js';
import { createMemoryVaultCache } from '../src/lib/vault-cache.js';
import { createFakeWallet } from './support/fake-wallet.js';
import { createFakeNetwork } from './support/fake-network.js';
import { createFakePinService } from './support/fake-pin-service.js';

const passphrase = 'correct horse battery';
const vault = { profile: { displayName: 'Ada Example', avatarUrl: '', bio: 'Synthetic' } };

function memoryStorage() {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
  };
}

function serviceFor(wallet, network, options = {}) {
  return new VaultStorageService({
    signer: wallet,
    pointers: network.pointers,
    ipfs: network.ipfs,
    cache: createMemoryVaultCache(),
    retryDelaysMs: [],
    ...options,
  });
}

test('pin settings require https and reject credentials, queries, and fragments', () => {
  assert.equal(normalizePinEndpoint('https://pins.test/psa/'), 'https://pins.test/psa');
  assert.throws(() => normalizePinEndpoint('http://pins.test/psa'), /https/);
  assert.throws(() => normalizePinEndpoint('https://user:pw@pins.test/psa'), /credentials/);
  assert.throws(() => normalizePinEndpoint('https://pins.test/psa?key=1'), /query/);
  assert.throws(() => normalizePinEndpoint('not a url'));
});

test('pin settings round-trip through local storage and clear', () => {
  const storage = memoryStorage();
  assert.equal(readPinConfig(storage), null);
  writePinConfig({ endpoint: 'https://pins.test/psa/', token: ' abc ' }, storage);
  assert.deepEqual(readPinConfig(storage), { endpoint: 'https://pins.test/psa', token: 'abc' });
  clearPinConfig(storage);
  assert.equal(readPinConfig(storage), null);
});

test('pin settings refuse an empty token and ignore corrupt stored values', () => {
  const storage = memoryStorage();
  assert.throws(() => writePinConfig({ endpoint: 'https://pins.test/psa', token: '  ' }, storage), /token/);
  storage.setItem('closeby-pin-service', '{not json');
  assert.equal(readPinConfig(storage), null);
});

test('pin posts the CID with the bearer token and returns the request status', async () => {
  const service = createFakePinService();
  const client = createPinningClient({ endpoint: service.endpoint, token: service.token, fetchFn: service.fetchFn });
  const result = await client.pin('bafy-test-1');
  assert.equal(result.status, 'queued');
  assert.ok(result.requestId);
  assert.deepEqual(service.pins().map((pin) => pin.cid), ['bafy-test-1']);
});

test('pin reports a rejected token as a PinServiceError without a request', async () => {
  const service = createFakePinService();
  const client = createPinningClient({ endpoint: service.endpoint, token: 'wrong', fetchFn: service.fetchFn });
  await assert.rejects(client.pin('bafy-test-1'), (error) => error instanceof PinServiceError && /401/.test(error.message));
  assert.equal(service.pins().length, 0);
});

test('pin treats a failed status from the service as an error', async () => {
  const service = createFakePinService({ initialStatus: 'failed' });
  const client = createPinningClient({ endpoint: service.endpoint, token: service.token, fetchFn: service.fetchFn });
  await assert.rejects(client.pin('bafy-test-1'), PinServiceError);
});

test('pin reports an unreachable service as a PinServiceError', async () => {
  const service = createFakePinService();
  service.setUnreachable(true);
  const client = createPinningClient({ endpoint: service.endpoint, token: service.token, fetchFn: service.fetchFn });
  await assert.rejects(client.pin('bafy-test-1'), /could not be reached/);
});

test('unpin deletes every pin request for the CID and leaves other CIDs alone', async () => {
  const service = createFakePinService();
  const client = createPinningClient({ endpoint: service.endpoint, token: service.token, fetchFn: service.fetchFn });
  await client.pin('bafy-a');
  await client.pin('bafy-a');
  await client.pin('bafy-b');
  await client.unpin('bafy-a');
  assert.deepEqual(service.pins().map((pin) => pin.cid), ['bafy-b']);
});

test('the remote pinner is a no-op when no service is configured', async () => {
  const pinner = createRemotePinner({ readConfig: () => null });
  assert.equal(await pinner.pin('bafy-test-1'), null);
  await pinner.unpin('bafy-test-1');
});

test('the remote pinner reads the current config on each call', async () => {
  const service = createFakePinService();
  let config = null;
  const pinner = createRemotePinner({ readConfig: () => config, fetchFn: service.fetchFn });
  assert.equal(await pinner.pin('bafy-1'), null);
  config = { endpoint: service.endpoint, token: service.token };
  assert.equal((await pinner.pin('bafy-2')).status, 'queued');
});

test('describes each pin state for the user', () => {
  assert.match(describePinState({ state: 'pinned' }), /Pinned remotely/);
  assert.match(describePinState({ state: 'failed', message: 'boom' }), /boom.*may not be able to load/);
  assert.match(describePinState({ state: 'not-configured' }), /Not pinned remotely/);
});

test('publishes and pins the CID after the IPFS upload', async () => {
  const wallet = createFakeWallet(1);
  const network = createFakeNetwork();
  const service = createFakePinService({ initialStatus: 'pinned' });
  const pinner = createRemotePinner({
    readConfig: () => ({ endpoint: service.endpoint, token: service.token }),
    fetchFn: service.fetchFn,
  });
  const published = await serviceFor(wallet, network, { pinner }).encryptAndPublish(vault, wallet.address, passphrase);

  assert.deepEqual(published.pin, { state: 'pinned' });
  assert.deepEqual(service.pins().map((pin) => pin.cid), [published.cid]);
  const resolved = await serviceFor(createFakeWallet(1), network).resolveAndDecrypt(wallet.address, passphrase);
  assert.equal(resolved.cid, published.cid);
});

test('a failed remote pin still publishes the pointer and reports the failure', async () => {
  const wallet = createFakeWallet(1);
  const network = createFakeNetwork();
  const service = createFakePinService();
  service.setUnreachable(true);
  const pinner = createRemotePinner({
    readConfig: () => ({ endpoint: service.endpoint, token: service.token }),
    fetchFn: service.fetchFn,
  });
  const published = await serviceFor(wallet, network, { pinner }).encryptAndPublish(vault, wallet.address, passphrase);

  assert.equal(published.pin.state, 'failed');
  assert.equal(network.events().length, 1);
  const resolved = await serviceFor(createFakeWallet(1), network).resolveAndDecrypt(wallet.address, passphrase);
  assert.equal(resolved.cid, published.cid);
});

test('reports not-configured when no pinner is supplied, and the publish still succeeds', async () => {
  const wallet = createFakeWallet(1);
  const network = createFakeNetwork();
  const published = await serviceFor(wallet, network).encryptAndPublish(vault, wallet.address, passphrase);
  assert.deepEqual(published.pin, { state: 'not-configured' });
  assert.equal(network.events().length, 1);
});

test('a forced write is pinned like any other publish', async () => {
  const wallet = createFakeWallet(1);
  const network = createFakeNetwork();
  const service = createFakePinService();
  const pinner = createRemotePinner({
    readConfig: () => ({ endpoint: service.endpoint, token: service.token }),
    fetchFn: service.fetchFn,
  });
  const published = await serviceFor(wallet, network, { pinner }).encryptAndPublish(vault, wallet.address, passphrase, { force: true });
  assert.equal(published.pin.state, 'queued');
  assert.equal(service.pins().length, 1);
});

test('deleting the vault removes the remote pin for the last published CID', async () => {
  const wallet = createFakeWallet(1);
  const network = createFakeNetwork();
  const service = createFakePinService();
  const pinner = createRemotePinner({
    readConfig: () => ({ endpoint: service.endpoint, token: service.token }),
    fetchFn: service.fetchFn,
  });
  const published = await serviceFor(wallet, network, { pinner }).encryptAndPublish(vault, wallet.address, passphrase);
  await serviceFor(createFakeWallet(1), network, { pinner }).deleteVault(wallet.address);
  assert.equal(service.pins().some((pin) => pin.cid === published.cid), false);
  assert.equal(network.events().at(-1).content.includes(published.cid), false);
});

test('a failed remote unpin does not undo the vault deletion', async () => {
  const wallet = createFakeWallet(1);
  const network = createFakeNetwork();
  const service = createFakePinService();
  const pinner = createRemotePinner({
    readConfig: () => ({ endpoint: service.endpoint, token: 'revoked' }),
    fetchFn: service.fetchFn,
  });
  await serviceFor(wallet, network).encryptAndPublish(vault, wallet.address, passphrase);
  await serviceFor(createFakeWallet(1), network, { pinner }).deleteVault(wallet.address);
  assert.equal(network.events().length, 1);
});
