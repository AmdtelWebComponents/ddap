import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRemotePinner } from '../src/lib/pinning-service.js';
import { VaultStorageService } from '../src/lib/vault-storage-service.js';
import { createMemoryVaultCache } from '../src/lib/vault-cache.js';
import { createFakeWallet } from './support/fake-wallet.js';
import { createFakeNetwork } from './support/fake-network.js';
import { createFakeRemoteUploader } from './support/fake-remote-uploader.js';

const passphrase = 'correct horse battery';
const vault = { profile: { displayName: 'Ada Example', avatarUrl: '', bio: 'Synthetic' } };

const services = [
  { id: 'pinata', name: 'Pinata', endpoint: 'https://api.pinata.cloud/psa', token: 'a', enabled: true },
  { id: 'other', name: 'Other', endpoint: 'https://pins.example.test/psa', token: 'b', enabled: true },
];

test('pin skips services listed in skipIds and still pins the rest', async () => {
  const urls = [];
  const fetchFn = async (url) => {
    urls.push(url);
    return Response.json({ requestid: 'r1', status: 'queued' });
  };
  const pinner = createRemotePinner({ readServices: () => services, fetchFn, log() {} });

  await pinner.pin('bafyskip', { skipIds: ['pinata'] });

  assert.deepEqual(urls, ['https://pins.example.test/psa/pins']);
});

test('publish passes the upload service id to the pinner as skipIds', async () => {
  const network = createFakeNetwork();
  const wallet = createFakeWallet();
  const seen = [];
  const pinner = {
    async pin(cid, options) {
      seen.push({ cid, options });
      return { state: 'not-configured', services: [] };
    },
    async unpin() {
      return { state: 'not-configured', services: [] };
    },
  };
  const remote = createFakeRemoteUploader({ serviceId: 'pinata', cid: 'bafyup' });
  const service = new VaultStorageService({
    signer: wallet,
    pointers: network.pointers,
    ipfs: createNoNode(network),
    cache: createMemoryVaultCache(),
    retryDelaysMs: [],
    pinner,
    remoteUploader: remote,
  });

  const result = await service.encryptAndPublish(vault, wallet.address, passphrase);

  assert.equal(result.cid, 'bafyup');
  assert.deepEqual(seen, [{ cid: 'bafyup', options: { skipIds: ['pinata'] } }]);
});

test('publish through the local node does not skip any pin service', async () => {
  const network = createFakeNetwork();
  const wallet = createFakeWallet();
  const seen = [];
  const pinner = {
    async pin(cid, options) {
      seen.push(options);
      return { state: 'not-configured', services: [] };
    },
    async unpin() {
      return { state: 'not-configured', services: [] };
    },
  };
  const service = new VaultStorageService({
    signer: wallet,
    pointers: network.pointers,
    ipfs: network.ipfs,
    cache: createMemoryVaultCache(),
    retryDelaysMs: [],
    pinner,
  });

  await service.encryptAndPublish(vault, wallet.address, passphrase);

  assert.deepEqual(seen, [{ skipIds: [] }]);
});

test('save mirrors to the backup and keeps the Kubo CID as canonical on a CID mismatch', async () => {
  const network = createFakeNetwork();
  const wallet = createFakeWallet();
  const remote = createFakeRemoteUploader({ serviceId: 'pinata', cid: 'bafyremote1' });
  const service = new VaultStorageService({
    signer: wallet,
    pointers: network.pointers,
    ipfs: network.ipfs,
    cache: createMemoryVaultCache(),
    retryDelaysMs: [],
    remoteUploader: remote,
  });

  const result = await service.encryptAndPublish(vault, wallet.address, passphrase);

  assert.equal(remote.uploads.length, 1);
  assert.notEqual(result.cid, 'bafyremote1');
  assert.equal(result.upload.source, 'local-node');
  assert.equal(result.upload.backup.state, 'mismatch');
});

test('save with the Kubo node down makes the backup the canonical copy', async () => {
  const network = createFakeNetwork();
  const wallet = createFakeWallet();
  const remote = createFakeRemoteUploader({ serviceId: 'pinata', cid: 'bafyremote1' });
  const service = new VaultStorageService({
    signer: wallet,
    pointers: network.pointers,
    ipfs: createNoNode(network),
    cache: createMemoryVaultCache(),
    retryDelaysMs: [],
    remoteUploader: remote,
  });

  const result = await service.encryptAndPublish(vault, wallet.address, passphrase);

  assert.equal(result.cid, 'bafyremote1');
  assert.equal(result.upload.source, 'remote');
  assert.equal(result.upload.backup.state, 'primary');
});

test('a failed backup does not block a save that Kubo accepted', async () => {
  const network = createFakeNetwork();
  const wallet = createFakeWallet();
  const remote = createFakeRemoteUploader({ fail: true });
  const service = new VaultStorageService({
    signer: wallet,
    pointers: network.pointers,
    ipfs: network.ipfs,
    cache: createMemoryVaultCache(),
    retryDelaysMs: [],
    remoteUploader: remote,
  });

  const result = await service.encryptAndPublish(vault, wallet.address, passphrase);

  assert.equal(result.upload.source, 'local-node');
  assert.equal(result.upload.backup.state, 'failed');
});

/** Node-less store that delegates reads to the fake network but rejects writes, forcing the remote upload path. */
function createNoNode(network) {
  return {
    add: async () => { throw new Error('no node'); },
    fetchBytes: (cid) => network.ipfs.fetchBytes(cid),
  };
}
