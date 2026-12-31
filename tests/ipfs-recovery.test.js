import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createIpfsStore, gatewayOrder, FALLBACK_GATEWAYS } from '../src/lib/ipfs-transport.js';
import { VaultStorageService } from '../src/lib/vault-storage-service.js';
import { createMemoryVaultCache } from '../src/lib/vault-cache.js';
import { VaultDataNotFoundError } from '../src/lib/vault-errors.js';
import { createFakeWallet } from './support/fake-wallet.js';
import { createFakeNetwork } from './support/fake-network.js';

const passphrase = 'correct horse battery';
const vault = { profile: { displayName: 'Ada Example', avatarUrl: '', bio: 'Synthetic' } };

test('gatewayOrder puts the configured gateway first and drops duplicates', () => {
  const order = gatewayOrder('https://ipfs.io/');
  assert.equal(order[0], 'https://ipfs.io');
  assert.deepEqual(order, [...new Set(order)]);
  assert.deepEqual(order.slice(1), FALLBACK_GATEWAYS.filter((url) => url !== 'https://ipfs.io'));
});

test('gatewayOrder puts dedicated Pinata gateways first, in configured order', () => {
  const order = gatewayOrder('https://ipfs.io, https://first.mypinata.cloud/, https://second.mypinata.cloud');
  assert.deepEqual(order.slice(0, 4), ['https://first.mypinata.cloud', 'https://second.mypinata.cloud', 'https://ipfs.io', 'https://dweb.link']);
  assert.deepEqual(order, [...new Set(order)]);
});

test('fetchBytesWithSource moves past a CORS-blocked dedicated gateway and reports the server', async (t) => {
  t.mock.method(console, 'warn', () => {});
  const fetchFn = async (url) => {
    if (url.startsWith('https://dedicated.mypinata.cloud/')) throw new TypeError('Failed to fetch');
    return new Response(new Uint8Array([1, 2]));
  };
  const store = createIpfsStore({ client: null, gateway: 'https://dedicated.mypinata.cloud', fetchFn });

  const result = await store.fetchBytesWithSource('bafyc');

  assert.deepEqual([...result.bytes], [1, 2]);
  assert.equal(result.gateway, 'https://ipfs.io');
  assert.equal(result.dedicated, false);
});

test('a failed read lists each gateway failure and the last error', async (t) => {
  t.mock.method(console, 'warn', () => {});
  const fetchFn = async (url) => {
    if (url.startsWith('https://dedicated.mypinata.cloud/')) throw new TypeError('Failed to fetch');
    return new Response(null, { status: 429 });
  };
  const store = createIpfsStore({ client: null, gateway: 'https://dedicated.mypinata.cloud', fetchFn });

  await assert.rejects(store.fetchBytesWithSource('bafyd'), (error) => {
    assert.ok(error instanceof VaultDataNotFoundError);
    assert.equal(error.failures[0].reason, 'Failed to fetch');
    assert.equal(error.failures.length, gatewayOrder('https://dedicated.mypinata.cloud').length);
    assert.equal(error.failures.at(-1).reason, 'HTTP 429');
    return true;
  });
});

test('fetchBytes falls through failing gateways to the next one', async () => {
  const seen = [];
  const fetchFn = async (url) => {
    seen.push(url);
    if (url.startsWith('https://broken.test/')) throw new Error('network');
    if (url.startsWith('https://ipfs.io/')) return new Response(null, { status: 504 });
    return new Response(new Uint8Array([7, 8]));
  };
  const store = createIpfsStore({ client: null, gateway: 'https://broken.test', fetchFn });

  const bytes = await store.fetchBytes('bafyx');

  assert.deepEqual([...bytes], [7, 8]);
  assert.deepEqual(seen, ['https://broken.test/ipfs/bafyx', 'https://ipfs.io/ipfs/bafyx', 'https://dweb.link/ipfs/bafyx']);
});

test('fetchBytes throws VaultDataNotFoundError only after every gateway fails', async () => {
  const seen = [];
  const fetchFn = async (url) => {
    seen.push(url);
    return new Response(null, { status: 404 });
  };
  const store = createIpfsStore({ client: null, gateway: 'https://gateway.test', fetchFn });

  await assert.rejects(store.fetchBytes('bafyz'), VaultDataNotFoundError);
  assert.equal(seen.length, gatewayOrder('https://gateway.test').length);
});

test('recoverByCid opens a vault from its CID without reading or writing the pointer', async () => {
  const network = createFakeNetwork();
  const wallet = createFakeWallet();
  const publisher = new VaultStorageService({
    signer: wallet, pointers: network.pointers, ipfs: network.ipfs, cache: createMemoryVaultCache(), retryDelaysMs: [],
  });
  const published = await publisher.encryptAndPublish(vault, wallet.address, passphrase);
  const eventsBefore = network.events().length;

  // A fresh device: no cache and no pointer lookups, only the CID.
  const recoverer = new VaultStorageService({
    signer: wallet, pointers: { latest: async () => { throw new Error('pointer must not be read'); } }, ipfs: network.ipfs, cache: createMemoryVaultCache(), retryDelaysMs: [],
  });
  const recovered = await recoverer.recoverByCid(wallet.address, passphrase, published.cid);

  assert.deepEqual(recovered.vault, vault);
  assert.equal(recovered.source, 'ipfs-recovery');
  assert.equal(recovered.trusted, false);
  assert.equal(network.events().length, eventsBefore, 'no pointer was written');
});

test('recoverByCid rejects the wrong passphrase', async () => {
  const network = createFakeNetwork();
  const wallet = createFakeWallet();
  const service = new VaultStorageService({
    signer: wallet, pointers: network.pointers, ipfs: network.ipfs, cache: createMemoryVaultCache(), retryDelaysMs: [],
  });
  const published = await service.encryptAndPublish(vault, wallet.address, passphrase);

  await assert.rejects(service.recoverByCid(wallet.address, 'wrong passphrase value', published.cid));
});
