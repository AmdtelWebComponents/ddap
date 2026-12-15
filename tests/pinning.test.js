import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addPinService, clearPinServices, normalizePinEndpoint, PIN_PRESETS, readPinServices, removePinService, setPinServiceEnabled } from '../src/lib/pin-settings.js';
import { createPinningClient, createRemotePinner, describePinSummary, hintForFailure, PinServiceError, summarizePins } from '../src/lib/pinning-service.js';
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

/** A stored service entry pointing at a fake pinning service. */
function svc(id, pinService, overrides = {}) {
  return { id, name: `Service ${id}`, endpoint: pinService.endpoint, token: pinService.token, enabled: true, ...overrides };
}

/** Routes requests to the fake service whose endpoint prefixes the URL. */
function routeFetch(...pinServices) {
  return (url, init) => pinServices.find((pinService) => url.startsWith(pinService.endpoint)).fetchFn(url, init);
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

test('services can be added, disabled, re-enabled, and removed on this device', () => {
  const storage = memoryStorage();
  assert.deepEqual(readPinServices(storage), []);
  const afterFirst = addPinService({ name: 'Pinata', endpoint: 'https://api.pinata.cloud/psa/', token: ' jwt ' }, storage);
  const [first] = afterFirst;
  assert.equal(first.name, 'Pinata');
  assert.equal(first.endpoint, 'https://api.pinata.cloud/psa');
  assert.equal(first.token, 'jwt');
  assert.equal(first.enabled, true);
  const afterSecond = addPinService({ endpoint: 'https://api.filebase.io/v1/ipfs', token: 'bucket-token' }, storage);
  const second = afterSecond[1];
  assert.equal(second.name, 'api.filebase.io');
  assert.equal(setPinServiceEnabled(first.id, false, storage)[0].enabled, false);
  assert.equal(setPinServiceEnabled(first.id, true, storage)[0].enabled, true);
  assert.equal(removePinService(second.id, storage).length, 1);
  clearPinServices(storage);
  assert.deepEqual(readPinServices(storage), []);
});

test('adding a service rejects plain http, a /pins path, and an empty token', () => {
  const storage = memoryStorage();
  assert.throws(() => addPinService({ endpoint: 'http://pins.test/psa', token: 'x' }, storage), /https/);
  assert.throws(() => addPinService({ endpoint: 'https://api.pinata.cloud/psa/pins', token: 'x' }, storage), /\/pins/);
  assert.throws(() => addPinService({ endpoint: 'https://pins.test/psa', token: '  ' }, storage), /token/);
  assert.deepEqual(readPinServices(storage), []);
});

test('stored services ignore corrupt JSON and invalid entries', () => {
  const storage = memoryStorage();
  storage.setItem('closeby-pin-services', '{not json');
  assert.deepEqual(readPinServices(storage), []);
  storage.setItem('closeby-pin-services', JSON.stringify([
    { id: 'a', name: 'Bad', endpoint: 'http://pins.test/psa', token: 't', enabled: true },
    { id: 'b', name: 'Off', endpoint: 'https://pins.test/psa', token: 't', enabled: false },
  ]));
  const services = readPinServices(storage);
  assert.equal(services.length, 1);
  assert.equal(services[0].enabled, false);
});

test('presets provide the Pinata and Filebase service roots', () => {
  assert.deepEqual(PIN_PRESETS.map((preset) => preset.endpoint), ['https://api.pinata.cloud/psa', 'https://api.filebase.io/v1/ipfs']);
  for (const preset of PIN_PRESETS) assert.equal(normalizePinEndpoint(preset.endpoint), preset.endpoint);
});

test('hints explain common failures', () => {
  assert.match(hintForFailure(401), /token/);
  assert.match(hintForFailure(404), /service root/);
  assert.match(hintForFailure(400, '{"error":"JWT required"}'), /JWT/);
  assert.match(hintForFailure(503), /internal error/);
  assert.equal(hintForFailure(418), '');
});

test('a rejected request carries HTTP status, a truncated body, and a hint', async () => {
  const service = createFakePinService();
  service.setFailure({ status: 404, body: `<html>${'x'.repeat(500)}</html>` });
  const client = createPinningClient({ endpoint: service.endpoint, token: service.token, fetchFn: service.fetchFn });
  const error = await client.pin('bafy-test-1').catch((caught) => caught);
  assert.ok(error instanceof PinServiceError);
  assert.equal(error.status, 404);
  assert.ok(error.body.length <= 200);
  assert.match(error.hint, /service root/);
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

test('the remote pinner is a no-op when no service is enabled', async () => {
  const service = createFakePinService();
  const pinner = createRemotePinner({ readServices: () => [svc('a', service, { enabled: false })], fetchFn: service.fetchFn });
  const summary = await pinner.pin('bafy-test-1');
  assert.equal(summary.state, 'not-configured');
  assert.deepEqual(summary.services, []);
  assert.equal(service.pins().length, 0);
  await pinner.unpin('bafy-test-1');
});

test('the remote pinner reads the current services on each call', async () => {
  const service = createFakePinService();
  let services = [];
  const pinner = createRemotePinner({ readServices: () => services, fetchFn: service.fetchFn });
  assert.equal((await pinner.pin('bafy-1')).state, 'not-configured');
  services = [svc('a', service)];
  assert.equal((await pinner.pin('bafy-2')).state, 'queued');
});

test('pins to every enabled service and skips disabled ones', async () => {
  const first = createFakePinService({ endpoint: 'https://first.test/psa' });
  const second = createFakePinService({ endpoint: 'https://second.test/psa', token: 'second-token' });
  const off = createFakePinService({ endpoint: 'https://off.test/psa' });
  const pinner = createRemotePinner({
    readServices: () => [svc('a', first), svc('b', second), svc('c', off, { enabled: false })],
    fetchFn: routeFetch(first, second, off),
  });
  const summary = await pinner.pin('bafy-2');
  assert.equal(summary.state, 'queued');
  assert.equal(summary.services.length, 2);
  assert.equal(first.pins().length, 1);
  assert.equal(second.pins().length, 1);
  assert.equal(off.pins().length, 0);
});

test('one failing service does not stop the others and the aggregate is partial', async () => {
  const healthy = createFakePinService({ endpoint: 'https://healthy.test/psa', initialStatus: 'pinned' });
  const down = createFakePinService({ endpoint: 'https://down.test/psa' });
  down.setUnreachable(true);
  const pinner = createRemotePinner({
    readServices: () => [svc('a', healthy), svc('b', down)],
    fetchFn: routeFetch(healthy, down),
  });
  const summary = await pinner.pin('bafy-3');
  assert.equal(summary.state, 'partial');
  assert.equal(healthy.pins().length, 1);
  const failed = summary.services.find((entry) => entry.state === 'failed');
  assert.match(failed.message, /could not be reached/);
  assert.equal(failed.httpStatus, null);
});

test('a rejected service records its HTTP status, body excerpt, and hint, and logs the failure', async () => {
  const service = createFakePinService();
  service.setFailure({ status: 401, body: '{"error":"bad token"}' });
  const logged = [];
  const pinner = createRemotePinner({
    readServices: () => [svc('a', service)],
    fetchFn: service.fetchFn,
    log: (...args) => logged.push(args),
  });
  const summary = await pinner.pin('bafy-4');
  const [result] = summary.services;
  assert.equal(summary.state, 'failed');
  assert.equal(result.httpStatus, 401);
  assert.match(result.body, /bad token/);
  assert.match(result.hint, /token/);
  assert.equal(logged.length, 1);
});

test('unpin removes the CID from every enabled service', async () => {
  const first = createFakePinService({ endpoint: 'https://a.test/psa' });
  const second = createFakePinService({ endpoint: 'https://b.test/psa', token: 'second-token' });
  const pinner = createRemotePinner({
    readServices: () => [svc('a', first), svc('b', second)],
    fetchFn: routeFetch(first, second),
  });
  await pinner.pin('bafy-5');
  const result = await pinner.unpin('bafy-5');
  assert.deepEqual(result.services.map((entry) => entry.state), ['removed', 'removed']);
  assert.equal(first.pins().length + second.pins().length, 0);
});

test('summarizePins maps per-service results to one aggregate state', () => {
  assert.equal(summarizePins([]).state, 'not-configured');
  assert.equal(summarizePins([{ state: 'pinned' }, { state: 'pinned' }]).state, 'pinned');
  assert.equal(summarizePins([{ state: 'queued' }, { state: 'pinned' }]).state, 'queued');
  assert.equal(summarizePins([{ state: 'failed' }]).state, 'failed');
  assert.equal(summarizePins([{ state: 'pinned' }, { state: 'failed' }]).state, 'partial');
});

test('describes each aggregate pin state for the user', () => {
  assert.match(describePinSummary({ state: 'pinned' }), /every enabled/);
  assert.match(describePinSummary({ state: 'partial' }), /some services/);
  assert.match(describePinSummary({ state: 'failed' }), /every enabled/);
  assert.match(describePinSummary({ state: 'not-configured' }), /No pinning service/);
});

test('publishes and pins the CID after the IPFS upload', async () => {
  const wallet = createFakeWallet(1);
  const network = createFakeNetwork();
  const service = createFakePinService({ initialStatus: 'pinned' });
  const pinner = createRemotePinner({ readServices: () => [svc('a', service)], fetchFn: service.fetchFn });
  const published = await serviceFor(wallet, network, { pinner }).encryptAndPublish(vault, wallet.address, passphrase);

  assert.equal(published.pin.state, 'pinned');
  assert.equal(published.pin.services.length, 1);
  assert.deepEqual(service.pins().map((pin) => pin.cid), [published.cid]);
  const resolved = await serviceFor(createFakeWallet(1), network).resolveAndDecrypt(wallet.address, passphrase);
  assert.equal(resolved.cid, published.cid);
});

test('a failed remote pin still publishes the pointer and reports the failure', async () => {
  const wallet = createFakeWallet(1);
  const network = createFakeNetwork();
  const service = createFakePinService();
  service.setUnreachable(true);
  const pinner = createRemotePinner({ readServices: () => [svc('a', service)], fetchFn: service.fetchFn });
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
  assert.equal(published.pin.state, 'not-configured');
  assert.equal(network.events().length, 1);
});

test('a forced write is pinned like any other publish', async () => {
  const wallet = createFakeWallet(1);
  const network = createFakeNetwork();
  const service = createFakePinService();
  const pinner = createRemotePinner({ readServices: () => [svc('a', service)], fetchFn: service.fetchFn });
  const published = await serviceFor(wallet, network, { pinner }).encryptAndPublish(vault, wallet.address, passphrase, { force: true });
  assert.equal(published.pin.state, 'queued');
  assert.equal(service.pins().length, 1);
});

test('deleting the vault removes the remote pin for the last published CID', async () => {
  const wallet = createFakeWallet(1);
  const network = createFakeNetwork();
  const service = createFakePinService();
  const pinner = createRemotePinner({ readServices: () => [svc('a', service)], fetchFn: service.fetchFn });
  const published = await serviceFor(wallet, network, { pinner }).encryptAndPublish(vault, wallet.address, passphrase);
  const result = await serviceFor(createFakeWallet(1), network, { pinner }).deleteVault(wallet.address);
  assert.equal(service.pins().some((pin) => pin.cid === published.cid), false);
  assert.equal(result.unpin.services[0].state, 'removed');
  assert.equal(network.events().at(-1).content.includes(published.cid), false);
});

test('a failed remote unpin does not undo the vault deletion', async () => {
  const wallet = createFakeWallet(1);
  const network = createFakeNetwork();
  const service = createFakePinService();
  const pinner = createRemotePinner({ readServices: () => [svc('a', service, { token: 'revoked' })], fetchFn: service.fetchFn });
  await serviceFor(wallet, network).encryptAndPublish(vault, wallet.address, passphrase);
  await serviceFor(createFakeWallet(1), network, { pinner }).deleteVault(wallet.address);
  assert.equal(network.events().length, 1);
});
