import { createIpfsStore } from '../../src/lib/ipfs-transport.js';
import { createNostrPointerStore, POINTER_D_TAG, POINTER_KIND } from '../../src/lib/nostr-pointer.js';

// Fake relay keeps the latest event per author and d-tag and does not filter by author, like an untrusted relay.
// Fake IPFS stores blocks by CID and serves them through a gateway-shaped fetch.
export function createFakeNetwork() {
  let events = [];
  const blobs = new Map();
  let counter = 0;
  let offline = false;
  let rejectWrites = false;

  const pool = {
    async ensureRelay() {
      if (offline) throw new Error('offline');
      return {};
    },
    subscribeMany(_relays, filter, params) {
      setTimeout(() => {
        if (offline) {
          params.onclose?.('offline');
          return;
        }
        events.filter((event) => event.kind === filter.kinds[0]
          && event.tags.some(([name, value]) => name === 'd' && filter['#d'].includes(value)))
          .forEach((event) => params.onevent?.(event));
        params.oneose?.();
      }, 0);
      return { close() {} };
    },
    publish(_relays, event) {
      if (offline || rejectWrites) return [Promise.reject(new Error('rejected'))];
      events = events.filter((existing) => !(existing.pubkey === event.pubkey
        && existing.tags.some(([name, value]) => name === 'd' && value === POINTER_D_TAG)));
      events.push(event);
      return [Promise.resolve('ok')];
    },
  };

  const client = {
    async add(bytes) {
      const cid = `bafyfake${++counter}`;
      blobs.set(cid, new Uint8Array(bytes));
      return { cid: { toString: () => cid } };
    },
  };

  const fetchFn = async (url) => {
    if (offline) throw new Error('offline');
    const cid = url.split('/ipfs/')[1];
    return blobs.has(cid) ? new Response(blobs.get(cid)) : new Response(null, { status: 404 });
  };

  return {
    pointers: createNostrPointerStore({ pool, relays: ['wss://test.relay'] }),
    ipfs: createIpfsStore({ client, fetchFn, gateway: 'https://gateway.test' }),
    events: () => events,
    injectEvent(event) {
      events.push(event);
    },
    setOffline(value) {
      offline = value;
    },
    setRejectWrites(value) {
      rejectWrites = value;
    },
    snapshot: () => events.slice(),
    restore(snapshot) {
      events = snapshot.slice();
    },
    blob: (cid) => blobs.get(cid),
    tamper(cid, transform) {
      blobs.set(cid, transform(blobs.get(cid)));
    },
    dropBlob: (cid) => blobs.delete(cid),
    pointerKind: POINTER_KIND,
  };
}
