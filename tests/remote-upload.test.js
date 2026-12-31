import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createIpfsStore } from '../src/lib/ipfs-transport.js';
import { createRemoteUploader, PINATA_UPLOAD_URL } from '../src/lib/remote-upload.js';
import { VaultStorageService } from '../src/lib/vault-storage-service.js';
import { createMemoryVaultCache } from '../src/lib/vault-cache.js';
import { VaultPublishError } from '../src/lib/vault-errors.js';
import { createFakeWallet } from './support/fake-wallet.js';
import { createFakeNetwork } from './support/fake-network.js';
import { createFakeRemoteUploader } from './support/fake-remote-uploader.js';

const passphrase = 'correct horse battery';
const vault = { profile: { displayName: 'Ada Example', avatarUrl: '', bio: 'Synthetic' } };
const UPLOAD_FAILED = 'Upload failed \u2013 no node and no remote upload succeeded.';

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

/** A Kubo-shaped store with no client, as when no local node is configured. */
function noNodeStore() {
  return createIpfsStore({ client: null, fetchFn: async () => new Response(null, { status: 404 }), gateway: 'https://gateway.test' });
}

/** A Kubo-shaped store whose add is rejected. */
function rejectingNodeStore() {
  return createIpfsStore({
    client: { add: async () => { throw new Error('node down'); } },
    fetchFn: async () => new Response(null, { status: 404 }),
    gateway: 'https://gateway.test',
  });
}

test('publish uses the local node as canonical and mirrors the packet to the remote backup', async () => {
  const network = createFakeNetwork();
  const wallet = createFakeWallet();
  const remote = createFakeRemoteUploader();
  const service = serviceFor(wallet, network, { remoteUploader: remote });

  const result = await service.encryptAndPublish(vault, wallet.address, passphrase);

  assert.equal(result.upload.source, 'local-node');
  assert.equal(result.upload.via, 'local node');
  assert.equal(result.cid.startsWith('bafyfake'), true);
  assert.equal(remote.uploads.length, 1);
});

test('publish falls back to the remote uploader when no local node is configured', async () => {
  const network = createFakeNetwork();
  const wallet = createFakeWallet();
  const remote = createFakeRemoteUploader({ via: 'Pinata', cid: 'bafyremoteA' });
  const service = serviceFor(wallet, network, { ipfs: noNodeStore(), remoteUploader: remote });

  const result = await service.encryptAndPublish(vault, wallet.address, passphrase);

  assert.equal(result.cid, 'bafyremoteA');
  assert.equal(result.upload.source, 'remote');
  assert.equal(result.upload.via, 'Pinata');
  assert.equal(remote.uploads.length, 1);
  assert.equal(result.upload.attempts[0].name, 'Local node');
  const latest = await network.pointers.fetchLatestPointer(result.npub);
  assert.equal(latest.cid, 'bafyremoteA', 'the pointer references the remote CID');
});

test('publish falls back to the remote uploader when the local node rejects the upload', async () => {
  const network = createFakeNetwork();
  const wallet = createFakeWallet();
  const remote = createFakeRemoteUploader({ via: 'Pinata', cid: 'bafyremoteB' });
  const service = serviceFor(wallet, network, { ipfs: rejectingNodeStore(), remoteUploader: remote });

  const result = await service.encryptAndPublish(vault, wallet.address, passphrase);

  assert.equal(result.cid, 'bafyremoteB');
  assert.equal(result.upload.source, 'remote');
  assert.equal(result.upload.attempts[0].name, 'Local node');
  assert.equal(result.upload.attempts[0].state, 'failed');
});

test('publish fails with the upload message when no node and no remote upload succeeds', async () => {
  const network = createFakeNetwork();
  const wallet = createFakeWallet();
  const remote = createFakeRemoteUploader({ via: 'Pinata', fail: true });
  const service = serviceFor(wallet, network, { ipfs: noNodeStore(), remoteUploader: remote });

  await assert.rejects(
    service.encryptAndPublish(vault, wallet.address, passphrase),
    (error) => error instanceof VaultPublishError && error.message === UPLOAD_FAILED && error.attempts.length === 2,
  );
  assert.equal(network.events().length, 0, 'no pointer is published when the upload fails');
});

test('publish fails with the upload message when no node is configured and no remote uploader exists', async () => {
  const network = createFakeNetwork();
  const wallet = createFakeWallet();
  const service = serviceFor(wallet, network, { ipfs: noNodeStore() });

  await assert.rejects(service.encryptAndPublish(vault, wallet.address, passphrase), { message: UPLOAD_FAILED });
  assert.equal(network.events().length, 0);
});

test('a remote upload is still pinned, and a pin failure does not block the pointer', async () => {
  const network = createFakeNetwork();
  const wallet = createFakeWallet();
  const remote = createFakeRemoteUploader({ via: 'Pinata', cid: 'bafyremoteC' });
  const pinned = [];
  const pinner = {
    async pin(cid) {
      pinned.push(cid);
      return { state: 'failed', services: [{ name: 'Pin', state: 'failed', message: 'down', hint: '', httpStatus: null, body: '' }] };
    },
    async unpin() {
      return { state: 'not-configured', services: [] };
    },
  };
  const service = serviceFor(wallet, network, { ipfs: noNodeStore(), remoteUploader: remote, pinner });

  const result = await service.encryptAndPublish(vault, wallet.address, passphrase);

  assert.deepEqual(pinned, ['bafyremoteC']);
  assert.equal(result.pin.state, 'failed');
  assert.equal(network.events().length, 1, 'the pointer is published even though pinning failed');
});

test('the remote uploader uses the first enabled service that succeeds and skips disabled ones', async () => {
  const calls = [];
  const fetchFn = async (url, init) => {
    if (url !== PINATA_UPLOAD_URL) return new Response('{}', { status: 500 });
    calls.push({ url, auth: init.headers.Authorization });
    if (init.headers.Authorization === 'Bearer bad') return new Response('{"error":"nope"}', { status: 401 });
    return Response.json({ data: { cid: 'bafyok' } });
  };
  const uploader = createRemoteUploader({
    fetchFn,
    readServices: () => [
      { id: '1', name: 'Disabled', endpoint: 'https://api.pinata.cloud/psa', token: 'off', enabled: false },
      { id: '2', name: 'Bad key', endpoint: 'https://api.pinata.cloud/psa', token: 'bad', enabled: true },
      { id: '3', name: 'Good key', endpoint: 'https://api.pinata.cloud/psa', token: 'good', enabled: true },
    ],
  });

  const result = await uploader.upload(new Uint8Array([1, 2, 3]));

  assert.equal(result.ok, true);
  assert.equal(result.cid, 'bafyok');
  assert.equal(result.via, 'Good key');
  assert.equal(result.attempts[0].httpStatus, 401);
  assert.deepEqual(calls.map((call) => call.auth), ['Bearer bad', 'Bearer good']);
  assert.ok(calls.every((call) => call.url === PINATA_UPLOAD_URL));
});

test('the Pinata upload is placed in the closeby-vault group, created when missing', async () => {
  const seen = [];
  const fetchFn = async (url, init) => {
    seen.push({ url, method: init.method ?? 'GET', body: init.body });
    if (url.startsWith('https://api.pinata.cloud/v3/groups/public?name=')) return Response.json({ groups: [] });
    if (url === 'https://api.pinata.cloud/v3/groups/public') return Response.json({ data: { id: 'group-1' } });
    return Response.json({ data: { cid: 'bafygroup' } });
  };
  const uploader = createRemoteUploader({
    fetchFn,
    readServices: () => [{ id: '1', name: 'Pinata', endpoint: 'https://api.pinata.cloud/psa', token: 'good', enabled: true }],
  });

  const result = await uploader.upload(new Uint8Array([1]));

  assert.equal(result.ok, true);
  const create = seen.find((call) => call.method === 'POST' && call.url.endsWith('/v3/groups/public'));
  assert.equal(JSON.parse(create.body).name, 'closeby-vault');
  const upload = seen.find((call) => call.url === PINATA_UPLOAD_URL);
  assert.equal(upload.body.get('group'), 'group-1');
});

test('the Pinata upload still succeeds without a group when the group call fails', async () => {
  const seen = [];
  const fetchFn = async (url, init) => {
    seen.push(url);
    if (url.startsWith('https://api.pinata.cloud/')) return new Response('{}', { status: 500 });
    return Response.json({ data: { cid: 'bafynogroup' } });
  };
  const uploader = createRemoteUploader({
    fetchFn,
    readServices: () => [{ id: '1', name: 'Pinata', endpoint: 'https://api.pinata.cloud/psa', token: 'good', enabled: true }],
  });

  const result = await uploader.upload(new Uint8Array([1]));

  assert.equal(result.ok, true);
  assert.equal(result.cid, 'bafynogroup');
});

test('the Pinata upload sends a multipart file with a v1 CID request', async () => {
  let seen;
  const fetchFn = async (url, init) => {
    seen = { url, init };
    return Response.json({ data: { cid: 'bafyform' } });
  };
  const uploader = createRemoteUploader({
    fetchFn,
    readServices: () => [{ id: '1', name: 'Pinata', endpoint: 'https://api.pinata.cloud/psa', token: 'jwt', enabled: true }],
  });

  const result = await uploader.upload(new Uint8Array([9, 9]));

  assert.equal(result.cid, 'bafyform');
  assert.equal(seen.url, 'https://uploads.pinata.cloud/v3/files');
  assert.equal(seen.init.method, 'POST');
  assert.equal(seen.init.headers.Authorization, 'Bearer jwt');
  assert.equal(seen.init.body.get('network'), 'public');
  assert.equal(seen.init.body.get('cid_version'), 'v1');
  assert.ok(seen.init.body.get('file') instanceof Blob);
});

test('services without a raw upload path are reported as skipped, not treated as success', async () => {
  const uploader = createRemoteUploader({
    fetchFn: async () => { throw new Error('should not be called'); },
    readServices: () => [{ id: '1', name: 'Filebase', endpoint: 'https://api.filebase.io/v1/ipfs', token: 't', enabled: true }],
  });

  const result = await uploader.upload(new Uint8Array([1]));

  assert.equal(result.ok, false);
  assert.equal(result.attempts[0].state, 'skipped');
  assert.match(result.attempts[0].message, /S3/);
});

test('upload failures carry the provider hint and never expose the token', async () => {
  const fetchFn = async () => new Response('{"error":"invalid jwt"}', { status: 403 });
  const uploader = createRemoteUploader({
    fetchFn,
    readServices: () => [{ id: '1', name: 'Pinata', endpoint: 'https://api.pinata.cloud/psa', token: 'secret-token', enabled: true }],
  });

  const result = await uploader.upload(new Uint8Array([1]));

  assert.equal(result.ok, false);
  assert.equal(result.attempts[0].httpStatus, 403);
  assert.match(result.attempts[0].hint, /JWT/);
  assert.equal(JSON.stringify(result).includes('secret-token'), false);
});
