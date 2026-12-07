import { finalizeEvent, SimplePool, verifyEvent } from 'nostr-tools';
import { VaultNotFoundError, VaultPublishError, VaultUnavailableError } from './vault-errors.js';

// Parameterized replaceable kind: relays keep only the latest pointer per author and d-tag.
export const POINTER_KIND = 30078;
export const POINTER_D_TAG = 'closeby-vault';
export const POINTER_VERSION = '1.0.0';
export const DEFAULT_RELAYS = ['wss://nostr.mom'];

/**
 * @param {{ cid: string, secretKey: Uint8Array, createdAt: number }} input
 */
export function buildPointerEvent({ cid, secretKey, createdAt }) {
  return finalizeEvent({
    kind: POINTER_KIND,
    created_at: createdAt,
    tags: [['d', POINTER_D_TAG]],
    content: JSON.stringify({ cid, version: POINTER_VERSION }),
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
  if (content?.version !== POINTER_VERSION || typeof content.cid !== 'string') return null;
  return { cid: content.cid, createdAt: event.created_at };
}

/**
 * @param {{ relays?: string[], pool?: SimplePool }} [options]
 */
export function createNostrPointerStore({ relays = DEFAULT_RELAYS, pool = new SimplePool() } = {}) {
  return {
    /** @param {string} publicKey hex @returns {Promise<{ cid: string, createdAt: number }>} */
    async fetchLatestPointer(publicKey) {
      try {
        await Promise.any(relays.map((url) => pool.ensureRelay(url)));
      } catch {
        throw new VaultUnavailableError();
      }
      let events;
      try {
        events = await pool.querySync(relays, {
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
      if (pointers.length === 0) throw new VaultNotFoundError();
      return pointers[0];
    },
    /** @param {ReturnType<typeof buildPointerEvent>} event */
    async publishPointer(event) {
      const results = await Promise.allSettled(pool.publish(relays, event));
      if (!results.some((result) => result.status === 'fulfilled')) {
        throw new VaultPublishError('No Nostr relay accepted the vault pointer.');
      }
    },
  };
}
