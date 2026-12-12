// Local copy of the encrypted vault payload. It never holds Nostr secret keys, passphrases, or plaintext.
const DB_VERSION = 1;
const STORE_NAME = 'vaults';

export function createMemoryVaultCache() {
  const entries = new Map();
  return {
    async get(name) {
      return entries.get(name) ?? null;
    },
    async put(name, entry) {
      entries.set(name, structuredClone(entry));
    },
    async delete(name) {
      entries.delete(name);
    },
  };
}

/** @param {{ dbName?: string, idb?: IDBFactory }} [options] */
export function createIndexedDbVaultCache({ dbName = 'closeby-vault-cache', idb = globalThis.indexedDB } = {}) {
  const dbPromise = new Promise((resolve, reject) => {
    const request = idb.open(dbName, DB_VERSION);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE_NAME);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

  /** @param {IDBTransactionMode} mode @param {(store: IDBObjectStore) => IDBRequest} action */
  async function run(mode, action) {
    const db = await dbPromise;
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE_NAME, mode);
      const request = action(transaction.objectStore(STORE_NAME));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  }

  return {
    async get(name) {
      return (await run('readonly', (store) => store.get(name))) ?? null;
    },
    async put(name, entry) {
      await run('readwrite', (store) => store.put(entry, name));
    },
    async delete(name) {
      await run('readwrite', (store) => store.delete(name));
    },
  };
}
