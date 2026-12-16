import { finalizeEvent, SimplePool, verifyEvent } from 'nostr-tools';
import { NOSTR_RELAYS } from './config.js';
import { VaultUnavailableError } from './vault-errors.js';

// Parameterized replaceable kind: relays keep only the latest pointer per author and d-tag.
export const POINTER_KIND = 30078;
export const POINTER_D_TAG = 'closeby-vault';
export const POINTER_VERSION = '2.0.0';
// Pointers written before storage backends were named carry only a CID; they are read as IPFS.
const LEGACY_POINTER_VERSION = '1.0.0';
export const STORAGE_BACKENDS = ['ipfs', 'r2', 's3', 'local'];
export const DEFAULT_RELAYS = NOSTR_RELAYS;
// Hard cap for one pointer lookup, across all relays.
export const QUERY_TIMEOUT_MS = 4000;
// After the first relay answers, wait this long for others so a lagging relay does not block the lookup.
export const QUORUM_GRACE_MS = 800;

/**
 * @param {{ storage: string, locator: string, secretKey: Uint8Array, createdAt: number }} input
 */
export function buildPointerEvent({ storage, locator, secretKey, createdAt }) {
  if (!STORAGE_BACKENDS.includes(storage)) throw new Error(`Unknown storage backend: ${storage}`);
  if (typeof locator !== 'string' || locator.length === 0) throw new Error('A pointer needs a locator.');
  return finalizeEvent({
    kind: POINTER_KIND,
    created_at: createdAt,
    tags: [['d', POINTER_D_TAG]],
    content: JSON.stringify({ storage, locator, version: POINTER_VERSION }),
  }, secretKey);
}

/** @param {{ secretKey: Uint8Array, createdAt: number }} input */
export function buildTombstoneEvent({ secretKey, createdAt }) {
  return finalizeEvent({
    kind: POINTER_KIND,
    created_at: createdAt,
    tags: [['d', POINTER_D_TAG]],
    content: JSON.stringify({ deleted: true, version: POINTER_VERSION }),
  }, secretKey);
}

/** Relays are untrusted: every event is checked for author, kind, tag, signature, and content shape. */
function parsePointer(event, publicKey) {
  if (event.pubkey !== publicKey || event.kind !== POINTER_KIND || !verifyEvent(event)) return null;
  if (!event.tags.some(([name, value]) => name === 'd' && value === POINTER_D_TAG)) return null;
  let content;
  try {
    content = JSON.parse(event.content);
  } catch {
    return null;
  }
  const known = content?.version === POINTER_VERSION || content?.version === LEGACY_POINTER_VERSION;
  if (!known) return null;
  if (content.deleted === true) return { deleted: true, createdAt: event.created_at };
  if (content.version === LEGACY_POINTER_VERSION) {
    if (typeof content.cid !== 'string') return null;
    return { deleted: false, storage: 'ipfs', locator: content.cid, cid: content.cid, createdAt: event.created_at };
  }
  if (!STORAGE_BACKENDS.includes(content.storage)) return null;
  if (typeof content.locator !== 'string' || content.locator.length === 0) return null;
  const cid = content.storage === 'ipfs' ? content.locator : null;
  return { deleted: false, storage: content.storage, locator: content.locator, cid, createdAt: event.created_at };
}

/**
 * Queries each relay separately. Resolves once every relay has answered or failed, or shortly after
 * the first answer, or at the hard timeout. Rejects only when no relay answered.
 */
function queryRelays(pool, relays, filter) {
  return new Promise((resolve, reject) => {
    const events = [];
    const subs = [];
    const status = relays.map(() => 'pending');
    let answered = 0;
    let graceTimer;
    let done = false;

    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(graceTimer);
      clearTimeout(hardTimer);
      subs.forEach((sub) => sub.close());
      if (answered > 0) resolve(events);
      else reject(new VaultUnavailableError());
    };
    const hardTimer = setTimeout(finish, QUERY_TIMEOUT_MS);
    const settle = (index, next) => {
      if (status[index] !== 'pending') return;
      status[index] = next;
      if (next === 'answered') {
        answered += 1;
        graceTimer ??= setTimeout(finish, QUORUM_GRACE_MS);
      }
      if (status.every((value) => value !== 'pending')) finish();
    };

    relays.forEach((url, index) => {
      try {
        subs.push(pool.subscribeMany([url], filter, {
          maxWait: QUERY_TIMEOUT_MS,
          onevent: (event) => events.push(event),
          oneose: () => settle(index, 'answered'),
          onclose: () => settle(index, 'failed'),
        }));
      } catch {
        settle(index, 'failed');
      }
    });
  });
}

/**
 * @param {{ relays?: string[], pool?: SimplePool }} [options]
 */
export function createNostrPointerStore({ relays = DEFAULT_RELAYS, pool = new SimplePool() } = {}) {
  return {
    /**
     * @param {string} publicKey hex
     * @returns {Promise<null | { deleted: true, createdAt: number } | { deleted: false, cid: string, createdAt: number }>}
     * Null means no pointer was ever published. A deleted pointer is a tombstone written by deleteVault.
     */
    async fetchLatestPointer(publicKey) {
      let events;
      try {
        events = await queryRelays(pool, relays, {
          kinds: [POINTER_KIND],
          authors: [publicKey],
          '#d': [POINTER_D_TAG],
          limit: 20,
        });
      } catch {
        throw new VaultUnavailableError();
      }
      const pointers = events
        .map((event) => parsePointer(event, publicKey))
        .filter(Boolean)
        .sort((a, b) => b.createdAt - a.createdAt);
      return pointers[0] ?? null;
    },
    /** @param {ReturnType<typeof buildPointerEvent>} event */
    async publishPointer(event) {
      const results = await Promise.allSettled(pool.publish(relays, event));
      if (!results.some((result) => result.status === 'fulfilled')) {
        throw new VaultUnavailableError('No Nostr relay accepted the vault pointer.');
      }
    },
  };
}
