// Live checks against real Nostr relays and an operator-run Kubo node.
// Skipped unless CLOSEBY_LIVE=1. Run with: pnpm run test:live
// Optional: PUBLIC_IPFS_API_URL (write API), CLOSEBY_IPFS_GATEWAY (read gateway, e.g. http://127.0.0.1:8080).
// Uses only synthetic keys and payloads; nothing here touches real user data.
import { test } from 'node:test';
import { ok, strictEqual } from 'node:assert/strict';
import { generateSecretKey, getPublicKey } from 'nostr-tools';
import { buildPointerEvent, createNostrPointerStore } from '../../src/lib/nostr-pointer.js';
import { createIpfsStore, DEFAULT_GATEWAY } from '../../src/lib/ipfs-transport.js';
import { IPFS_API_URL } from '../../src/lib/config.js';

const skipUnlessLive = process.env.CLOSEBY_LIVE === '1' ? false : 'Set CLOSEBY_LIVE=1 to run live checks';

test('a synthetic pointer published to relays can be read back', { skip: skipUnlessLive, timeout: 60_000 }, async () => {
  const store = createNostrPointerStore();
  const secretKey = generateSecretKey();
  const publicKey = getPublicKey(secretKey);
  const cid = `bafylive${Date.now()}`;
  const event = buildPointerEvent({ storage: 'ipfs', locator: cid, secretKey, createdAt: Math.floor(Date.now() / 1000) });

  await store.publishPointer(event);

  // Relays may lag behind each other; retry a few times before failing.
  let found;
  for (let attempt = 0; attempt < 5 && !found; attempt += 1) {
    try {
      found = await store.fetchLatestPointer(publicKey);
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
  }
  ok(found, 'no relay returned the published pointer');
  strictEqual(found.cid, cid);
});

test('a synthetic payload added to the Kubo API can be fetched from the gateway', {
  skip: skipUnlessLive || (IPFS_API_URL ? false : 'Set PUBLIC_IPFS_API_URL to run the IPFS check'),
  timeout: 60_000,
}, async () => {
  const gateway = process.env.CLOSEBY_IPFS_GATEWAY ?? DEFAULT_GATEWAY;
  const store = createIpfsStore({ apiUrl: IPFS_API_URL, gateway });
  const bytes = new TextEncoder().encode(`closeby live check ${Date.now()}`);

  const cid = await store.add(bytes);
  const fetched = await store.fetchBytes(cid);

  deepStrictEqualBytes(fetched, bytes);
});

/** @param {Uint8Array} actual @param {Uint8Array} expected */
function deepStrictEqualBytes(actual, expected) {
  strictEqual(actual.length, expected.length);
  for (let index = 0; index < expected.length; index += 1) strictEqual(actual[index], expected[index]);
}
