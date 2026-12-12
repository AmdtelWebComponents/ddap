import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateSecretKey, getPublicKey } from 'nostr-tools/pure';
import { buildPointerEvent, buildTombstoneEvent, createNostrPointerStore, QUERY_TIMEOUT_MS } from '../src/lib/nostr-pointer.js';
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
const pointer = buildPointerEvent({ cid: 'bafyexample', secretKey, createdAt: 1_700_000_000 });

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
