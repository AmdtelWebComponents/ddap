import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateSecretKey, getPublicKey } from 'nostr-tools/pure';
import { finalizeEvent } from 'nostr-tools';
import { buildPointerEvent, buildTombstoneEvent, createNostrPointerStore, POINTER_D_TAG, POINTER_KIND, QUERY_TIMEOUT_MS } from '../src/lib/nostr-pointer.js';
import { VaultUnavailableError } from '../src/lib/vault-errors.js';

// behaviour per relay URL: an array of events (answers), 'fail' (closes), or 'hang' (never answers).
function createRelayPool(behaviour) {
  return {
    subscribeMany(urls, _filter, params) {
      const mode = behaviour[urls[0]];
      if (mode === 'fail') {
        setTimeout(() => params.onclose?.('connection failed'), 0);
      } else if (Array.isArray(mode)) {
        setTimeout(() => {
          mode.forEach((event) => params.onevent?.(event));
          params.oneose?.();
        }, 0);
      }
      return { close() {} };
    },
    publish() {
      return [];
    },
  };
}

const secretKey = generateSecretKey();
const publicKey = getPublicKey(secretKey);
const pointer = buildPointerEvent({ storage: 'ipfs', locator: 'bafyexample', secretKey, createdAt: 1_700_000_000 });

test('a hanging relay does not block the lookup when another relay answers', async () => {
  const pool = createRelayPool({ 'wss://hang.test': 'hang', 'wss://ok.test': [pointer] });
  const store = createNostrPointerStore({ pool, relays: ['wss://hang.test', 'wss://ok.test'] });
  const started = Date.now();
  const result = await store.fetchLatestPointer(publicKey);
  assert.equal(result.cid, 'bafyexample');
  assert.ok(Date.now() - started < QUERY_TIMEOUT_MS, 'lookup must finish before the hard timeout');
});

test('a failing relay is skipped and the lookup still resolves', async () => {
  const pool = createRelayPool({ 'wss://down.test': 'fail', 'wss://ok.test': [pointer] });
  const store = createNostrPointerStore({ pool, relays: ['wss://down.test', 'wss://ok.test'] });
  const result = await store.fetchLatestPointer(publicKey);
  assert.equal(result.cid, 'bafyexample');
});

test('the lookup rejects when every relay fails', async () => {
  const pool = createRelayPool({ 'wss://a.test': 'fail', 'wss://b.test': 'fail' });
  const store = createNostrPointerStore({ pool, relays: ['wss://a.test', 'wss://b.test'] });
  await assert.rejects(store.fetchLatestPointer(publicKey), VaultUnavailableError);
});

test('a pointer names its storage backend and locator', async () => {
  const r2 = buildPointerEvent({ storage: 'r2', locator: 'vaults/abc.bin', secretKey, createdAt: 1_700_000_100 });
  const result = await createNostrPointerStore({ pool: createRelayPool({ 'wss://a.test': [r2] }), relays: ['wss://a.test'] }).fetchLatestPointer(publicKey);
  assert.deepEqual(result, { deleted: false, storage: 'r2', locator: 'vaults/abc.bin', cid: null, createdAt: 1_700_000_100 });
});

test('a legacy CID pointer is read as IPFS', async () => {
  const legacy = finalizeEvent({ kind: POINTER_KIND, created_at: 1_700_000_050, tags: [['d', POINTER_D_TAG]], content: JSON.stringify({ cid: 'bafylegacy', version: '1.0.0' }) }, secretKey);
  const result = await createNostrPointerStore({ pool: createRelayPool({ 'wss://a.test': [legacy] }), relays: ['wss://a.test'] }).fetchLatestPointer(publicKey);
  assert.deepEqual(result, { deleted: false, storage: 'ipfs', locator: 'bafylegacy', cid: 'bafylegacy', createdAt: 1_700_000_050 });
});

test('pointers naming an unknown backend are ignored, and the builder refuses them', async () => {
  const unknown = finalizeEvent({ kind: POINTER_KIND, created_at: 1_700_000_060, tags: [['d', POINTER_D_TAG]], content: JSON.stringify({ storage: 'dropbox', locator: 'x', version: '2.0.0' }) }, secretKey);
  const result = await createNostrPointerStore({ pool: createRelayPool({ 'wss://a.test': [unknown] }), relays: ['wss://a.test'] }).fetchLatestPointer(publicKey);
  assert.equal(result, null);
  assert.throws(() => buildPointerEvent({ storage: 'dropbox', locator: 'x', secretKey, createdAt: 1 }), /Unknown storage backend/);
});

test('a tombstone resolves as deleted and an empty relay resolves to null', async () => {
  const tombstone = buildTombstoneEvent({ secretKey, createdAt: 1_700_000_200 });
  const deleted = await createNostrPointerStore({ pool: createRelayPool({ 'wss://a.test': [tombstone] }), relays: ['wss://a.test'] }).fetchLatestPointer(publicKey);
  assert.deepEqual(deleted, { deleted: true, createdAt: 1_700_000_200 });

  const empty = await createNostrPointerStore({ pool: createRelayPool({ 'wss://a.test': [] }), relays: ['wss://a.test'] }).fetchLatestPointer(publicKey);
  assert.equal(empty, null);
});

test('the lookup gives up at the hard timeout when every relay hangs', async () => {
  const pool = createRelayPool({ 'wss://a.test': 'hang' });
  const store = createNostrPointerStore({ pool, relays: ['wss://a.test'] });
  const started = Date.now();
  await assert.rejects(store.fetchLatestPointer(publicKey), VaultUnavailableError);
  assert.ok(Date.now() - started >= QUERY_TIMEOUT_MS - 100);
});
