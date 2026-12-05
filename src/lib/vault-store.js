// Storage adapter for encrypted vault envelopes. Implementations only see opaque text.
const KEY_PREFIX = 'closeby.vault.v1.';

/**
 * @typedef {{ getItem(key: string): string | null, setItem(key: string, value: string): void, removeItem(key: string): void }} KeyValueStorage
 */

/** @param {KeyValueStorage} storage */
export function createVaultStore(storage) {
  return {
    /** @param {string} identity */
    async load(identity) {
      return storage.getItem(await storageKey(identity));
    },
    /** @param {string} identity @param {string} text */
    async save(identity, text) {
      storage.setItem(await storageKey(identity), text);
    },
  };
}

/** @returns {KeyValueStorage} */
export function createMemoryStorage() {
  const items = new Map();
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => { items.set(key, value); },
    removeItem: (key) => { items.delete(key); },
  };
}

/** @param {string} identity */
async function storageKey(identity) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(identity));
  const hex = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${KEY_PREFIX}${hex}`;
}
