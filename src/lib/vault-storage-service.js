// Encrypts vault payloads to IPFS and points a signed Nostr event at them; resolves the reverse path.
import { bech32FromAddress, bytesFromHex, challengePayloadHex, verifyChallengeSignature } from './cardano-auth.js';
import { decodeCbor } from './cbor.js';
import { fromBase64, toBase64, utf8, wipe } from './bytes.js';
import { buildPointerEvent, buildTombstoneEvent } from './nostr-pointer.js';
import { passphraseProblem } from './passphrase-strength.js';
import { deriveKemKeyPair, openPayload, sealPayload } from './pq-vault.js';
import { createMemoryVaultCache } from './vault-cache.js';
import { deriveNostrKeys, deriveVaultRoot, vaultKeyMessage } from './vault-keys.js';
import {
  VaultDataNotFoundError,
  VaultNotFoundError,
  VaultPublishError,
  VaultUnavailableError,
  WrongPassphraseError,
} from './vault-errors.js';

export const MIN_PASSPHRASE_LENGTH = 12;
const PLAINTEXT_SCHEMA = 1;
const COSE_SIGNATURE_INDEX = 3;
const DEFAULT_RETRY_DELAYS_MS = [500, 1000, 2000];
export const STORAGE_BACKEND_IDS = Object.freeze(['r2', 'ipfs', 'local-only']);
const LOCAL_STORAGE_ID = 'local';
const LOCAL_LOCATOR = 'device';
const R2_NOT_SET_UP_MESSAGE = 'Cloudflare R2 is selected but not set up. Add the endpoint, bucket, and keys in storage settings.';
const EXPORT_FORMAT = 'closeby-vault-backup';
const EXPORT_VERSION = 1;
const INVALID_EXPORT_MESSAGE = 'This file is not a Closeby vault backup.';
const TRANSIENT_ERRORS = [VaultNotFoundError, VaultDataNotFoundError, VaultUnavailableError];
const UPLOAD_FAILED_MESSAGE = 'Upload failed – no node and no remote upload succeeded.';

/**
 * Compares the remote mirror with the Kubo write. 'mismatch' means the same bytes got a different CID, so the mirror cannot be reached through the pointer.
 * @returns {{ state: 'synced' | 'mismatch' | 'failed' | 'not-configured' | 'primary', cid: string | null }}
 */
function backupStatus(nodeCid, remote) {
  if (remote.ok && !nodeCid) return { state: 'primary', cid: remote.cid };
  if (remote.ok) return { state: remote.cid === nodeCid ? 'synced' : 'mismatch', cid: remote.cid };
  return { state: remote.attempts?.length ? 'failed' : 'not-configured', cid: null };
}

/** Pointers and cache entries written before storage was named carry only a CID; those are IPFS. */
function locationOf(record) {
  return { storage: record.storage ?? 'ipfs', locator: record.locator ?? record.cid };
}

/** @param {{ storage: string, locator: string }} location */
function cidOf({ storage, locator }) {
  return storage === 'ipfs' ? locator : null;
}

/** @param {{ storage: string, locator: string }} a @param {{ storage: string, locator: string }} b */
function sameLocation(a, b) {
  return a.storage === b.storage && a.locator === b.locator;
}

export class VaultStorageService {
  #signer;
  #pointers;
  #ipfs;
  #pinner;
  #remoteUploader;
  #objectStore;
  #backend;
  #cache;
  #now;
  #retryDelaysMs;
  #keys = new Map();
  #destroyed = false;

  /**
   * @param {{
   *   signer: { signData(address: string, payloadHex: string): Promise<{ signature: string, key: string }> },
   *   pointers: ReturnType<import('./nostr-pointer.js').createNostrPointerStore>,
   *   ipfs: ReturnType<import('./ipfs-transport.js').createIpfsStore>,
   *   pinner?: { pin(cid: string, options?: { skipIds?: string[] }): Promise<PinSummary>, unpin(cid: string): Promise<PinSummary> },
   *   remoteUploader?: { upload(bytes: Uint8Array): Promise<{ ok: boolean, cid: string | null, via: string | null, attempts: Array<object> }> },
   *   objectStore?: { id: string, put(bytes: Uint8Array): Promise<string>, get(locator: string): Promise<Uint8Array>, delete(locator: string): Promise<void> } | null,
   *   cache?: { get(key: string): Promise<any>, put(key: string, entry: any): Promise<void>, delete(key: string): Promise<void> },
   *   now?: () => number,
   *   retryDelaysMs?: number[],
   * }} options
   */
  constructor({
    signer,
    pointers,
    ipfs,
    pinner = null,
    remoteUploader = null,
    objectStore = null,
    cache = createMemoryVaultCache(),
    now = Date.now,
    retryDelaysMs = DEFAULT_RETRY_DELAYS_MS,
  }) {
    this.#signer = signer;
    this.#pointers = pointers;
    this.#ipfs = ipfs;
    this.#pinner = pinner;
    this.#remoteUploader = remoteUploader;
    this.#objectStore = objectStore;
    this.#backend = objectStore?.id ?? 'ipfs';
    this.#cache = cache;
    this.#now = now;
    this.#retryDelaysMs = retryDelaysMs;
  }

  /**
   * Chooses where new saves go. Reads still follow each pointer's backend, so a store stays set for old vaults.
   * @param {{ backend: string, objectStore?: object | null }} config
   */
  configureStorage({ backend, objectStore = null }) {
    if (!STORAGE_BACKEND_IDS.includes(backend)) throw new Error('Unknown storage backend.');
    this.#backend = backend;
    this.#objectStore = objectStore;
  }

  /**
   * @param {unknown} vault @param {string} walletAddress hex address @param {string} passphrase
   * @param {{ force?: boolean }} [options] force skips the remote check; only after the user accepts overwriting.
   */
  async encryptAndPublish(vault, walletAddress, passphrase, { force = false } = {}) {
    assertPassphrase(passphrase);
    const problem = passphraseProblem(passphrase);
    if (problem) throw new Error(problem);
    const keys = await this.#keysFor(walletAddress);
    const localOnly = this.#backend === 'local-only';
    const remote = force || localOnly ? { revision: 0, location: null } : await this.#remoteVersion(keys, passphrase);
    const cached = await this.#cache.get(keys.publicKey);
    const revision = Math.max(remote.revision, cached?.revision ?? 0) + 1;
    const updatedAt = new Date(this.#now()).toISOString();

    const packet = await sealPayload({
      identity: keys.publicKey,
      plaintext: utf8(JSON.stringify({ schema: PLAINTEXT_SCHEMA, revision, updatedAt, vault })),
      passphrase,
      kemPublicKey: keys.kem.publicKey,
    });
    if (localOnly) {
      // The encrypted copy stays on this device; no pointer is published.
      const createdAt = Math.floor(this.#now() / 1000);
      await this.#cache.put(keys.publicKey, { storage: LOCAL_STORAGE_ID, locator: LOCAL_LOCATOR, packet, revision, updatedAt, createdAt, pending: false, force: false });
      return { npub: keys.publicKey, storage: LOCAL_STORAGE_ID, locator: LOCAL_LOCATOR, cid: null, revision, updatedAt, eventId: null, pin: { state: 'not-configured', services: [] }, upload: null, published: false };
    }
    const { storage, locator, upload } = await this.#storePacket(packet);
    const pin = storage === 'ipfs' ? await this.#pinAfterUpload(locator, upload) : { state: 'not-configured', services: [] };
    const createdAt = Math.floor(this.#now() / 1000);
    const event = buildPointerEvent({ storage, locator, secretKey: keys.secretKey, createdAt });
    // Stored locally before the relay write so a failed publish keeps the encrypted copy.
    await this.#cache.put(keys.publicKey, { storage, locator, packet, revision, updatedAt, createdAt, pending: true, force });

    await this.#pointers.publishPointer(event);
    await this.#cache.put(keys.publicKey, { storage, locator, packet, revision, updatedAt, createdAt, pending: false, force: false });
    if (remote.location && !sameLocation(remote.location, { storage, locator })) await this.#removeSuperseded(remote.location);
    return { npub: keys.publicKey, storage, locator, cid: cidOf({ storage, locator }), revision, updatedAt, eventId: event.id, pin, upload, published: true };
  }

  /**
   * Writes the packet to the Kubo node and mirrors it to the remote backup on every save.
   * The Kubo CID is canonical when Kubo accepts the write; otherwise the backup CID is used.
   * @param {Uint8Array} packet
   * @returns {Promise<{ storage: string, locator: string, upload: { source: 'local-node' | 'remote', via: string, remoteServiceId: string | null, backup: { state: string }, attempts: Array<object> } | null }>}
   */
  async #storePacket(packet) {
    if (this.#backend === 'r2') {
      if (!this.#objectStore) throw new VaultPublishError(R2_NOT_SET_UP_MESSAGE);
      const locator = await this.#objectStore.put(packet);
      return { storage: this.#objectStore.id, locator, upload: null };
    }
    const attempts = [];
    let nodeCid = null;
    try {
      nodeCid = await this.#ipfs.add(packet);
    } catch (error) {
      attempts.push({
        id: 'local-node',
        name: 'Local node',
        state: 'failed',
        message: error instanceof Error ? error.message : 'The local node failed.',
        hint: '',
        httpStatus: null,
        body: '',
      });
    }
    const remote = this.#remoteUploader
      ? await this.#remoteUploader.upload(packet).catch(() => ({ ok: false, cid: null, via: null, serviceId: null, attempts: [] }))
      : { ok: false, cid: null, via: null, serviceId: null, attempts: [] };
    attempts.push(...(remote.attempts ?? []));

    const cid = nodeCid ?? (remote.ok ? remote.cid : null);
    if (!cid) throw Object.assign(new VaultPublishError(UPLOAD_FAILED_MESSAGE), { attempts });
    return {
      storage: 'ipfs',
      locator: cid,
      upload: {
        source: nodeCid ? 'local-node' : 'remote',
        via: nodeCid ? 'local node' : remote.via,
        remoteServiceId: remote.ok ? remote.serviceId : null,
        backup: backupStatus(nodeCid, remote),
        attempts,
      },
    };
  }

  /**
   * Asks every enabled pinning service to keep the CID. Never throws: failures are reported so the publish can continue.
   * @param {string} cid
   * @returns {Promise<{ state: string, services: Array<object> }>}
   */
  async #pinAfterUpload(cid, upload) {
    if (!this.#pinner) return { state: 'not-configured', services: [] };
    try {
      return await this.#pinner.pin(cid, { skipIds: upload?.remoteServiceId ? [upload.remoteServiceId] : [] });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Remote pinning failed.';
      return { state: 'failed', services: [{ name: 'Pinning', state: 'failed', message, hint: '', httpStatus: null, body: '' }] };
    }
  }

  /**
   * Unpins or deletes a copy that a newer pointer replaced. Runs after the new pointer is live and never throws.
   * @param {{ storage: string, locator: string }} location
   */
  async #removeSuperseded({ storage, locator }) {
    if (storage === 'ipfs') {
      await Promise.allSettled([this.#ipfs.unpin?.(locator), this.#pinner?.unpin(locator)]);
      return;
    }
    if (this.#objectStore?.id === storage) await this.#objectStore.delete(locator).catch(() => {});
  }

  /** @param {string} walletAddress hex address */
  async hasLocalCopy(walletAddress) {
    const keys = await this.#keysFor(walletAddress);
    return Boolean(await this.#cache.get(keys.publicKey));
  }

  /**
   * Builds a backup from the device copy. The packet stays encrypted, so no passphrase is needed.
   * @param {string} walletAddress hex address
   */
  async exportVault(walletAddress) {
    const keys = await this.#keysFor(walletAddress);
    const cached = await this.#cache.get(keys.publicKey);
    if (!cached) throw new VaultNotFoundError('This device has no copy of the vault to export.');
    const { storage, locator } = locationOf(cached);
    return {
      format: EXPORT_FORMAT,
      version: EXPORT_VERSION,
      npub: keys.publicKey,
      storage,
      locator,
      revision: cached.revision,
      updatedAt: cached.updatedAt,
      packet: toBase64(cached.packet),
    };
  }

  /**
   * Opens a backup file with the vault passphrase. Nothing is written; the caller decides where it is saved.
   * @param {string} walletAddress hex address
   * @param {string} passphrase
   * @param {string} text file contents
   */
  async openExport(walletAddress, passphrase, text) {
    assertPassphrase(passphrase);
    const keys = await this.#keysFor(walletAddress);
    let file;
    try {
      file = JSON.parse(text);
    } catch {
      throw new Error(INVALID_EXPORT_MESSAGE);
    }
    if (file?.format !== EXPORT_FORMAT || file.version !== EXPORT_VERSION || typeof file.packet !== 'string') {
      throw new Error(INVALID_EXPORT_MESSAGE);
    }
    if (file.npub !== keys.publicKey) throw new Error('This backup belongs to a different wallet address.');
    let packet;
    try {
      packet = fromBase64(file.packet);
    } catch {
      throw new Error(INVALID_EXPORT_MESSAGE);
    }
    return this.#openPacket(packet, keys, passphrase);
  }

  /**
   * Replaces the Nostr pointer with a tombstone, clears the local copy, and locks. IPFS unpin is best-effort.
   * @param {string} walletAddress hex address
   */
  async deleteVault(walletAddress) {
    const keys = await this.#keysFor(walletAddress);
    const cached = await this.#cache.get(keys.publicKey);
    const latest = await this.#pointers.fetchLatestPointer(keys.publicKey).catch(() => null);
    const event = buildTombstoneEvent({ secretKey: keys.secretKey, createdAt: Math.floor(this.#now() / 1000) });
    await this.#pointers.publishPointer(event);
    await this.#cache.delete(keys.publicKey);
    const current = latest && !latest.deleted ? latest : cached && locationOf(cached);
    const cid = current?.storage === 'ipfs' ? current.locator : null;
    try {
      if (cid) await this.#ipfs.unpin?.(cid);
    } catch {
      // Best-effort: a failed unpin does not undo the deletion.
    }
    let unpin = null;
    try {
      if (cid) unpin = await this.#pinner?.unpin(cid) ?? null;
    } catch {
      // Best-effort: a remote service that keeps the pin still leaves the tombstone in place.
    }
    if (current?.storage === 'r2') await this.#removeSuperseded(current);
    await this.destroy();
    return { unpin };
  }

  /**
   * Reports whether a live pointer exists for this address. Throws VaultUnavailableError when relays are unreachable.
   * @param {string} walletAddress hex address
   */
  async hasVault(walletAddress, { onStep } = {}) {
    const keys = await this.#step(onStep, 'keys', () => this.#keysFor(walletAddress));
    const pointer = await this.#latestPointer(keys, onStep);
    return Boolean(pointer && !pointer.deleted);
  }

  /**
   * Finds the wallet's latest pointer, fetches and decrypts it, and falls back to the local copy (untrusted) when the network fails.
   * @param {string} walletAddress hex address @param {string} passphrase
   */
  async resolveAndDecrypt(walletAddress, passphrase, { onStep } = {}) {
    assertPassphrase(passphrase);
    const keys = await this.#step(onStep, 'keys', () => this.#keysFor(walletAddress));
    const cached = await this.#cache.get(keys.publicKey);

    let pointer;
    try {
      pointer = await this.#latestPointer(keys, onStep, { retry: true });
    } catch (error) {
      if (!cached || !TRANSIENT_ERRORS.some((ErrorType) => error instanceof ErrorType)) throw error;
      return this.#localFallback(cached, keys, passphrase);
    }
    if (pointer?.deleted) {
      // A tombstone means the vault was deleted. Only an unpublished local write survives it.
      if (cached?.pending) return this.#localFallback(cached, keys, passphrase);
      await this.#cache.delete(keys.publicKey);
      throw new VaultNotFoundError('This vault was deleted.');
    }
    if (!pointer) {
      // No pointer was ever published. A device copy is shown untrusted; otherwise there is no vault.
      if (!cached) throw new VaultNotFoundError();
      return this.#localFallback(cached, keys, passphrase);
    }

    let fetched;
    try {
      fetched = await this.#fetchPacket(pointer, onStep);
    } catch (error) {
      if (!cached || !TRANSIENT_ERRORS.some((ErrorType) => error instanceof ErrorType)) throw error;
      return this.#localFallback(cached, keys, passphrase);
    }
    const packet = fetched.bytes;

    const remote = await this.#step(onStep, 'decrypt', () => this.#openPacket(packet, keys, passphrase));
    const remoteVersion = { revision: remote.revision, createdAt: pointer.createdAt };
    if (cached && compareVersions(cached, remoteVersion) > 0) {
      const local = await this.#openPacket(cached.packet, keys, passphrase);
      return {
        ...local,
        source: 'local-cache',
        trusted: false,
        notice: 'The network copy is older than this device. Showing the newer local copy until it propagates.',
      };
    }
    if (!cached || compareVersions(cached, remoteVersion) < 0) {
      await this.#cache.put(keys.publicKey, { storage: pointer.storage, locator: pointer.locator, packet, revision: remote.revision, updatedAt: remote.updatedAt, createdAt: pointer.createdAt, pending: false });
    }
    return { ...remote, storage: pointer.storage, locator: pointer.locator, cid: cidOf(pointer), source: 'nostr-ipfs', trusted: true, retrieval: { gateway: fetched.gateway, dedicated: fetched.dedicated } };
  }

  /** @param {{ packet: Uint8Array }} cached */
  async #localFallback(cached, keys, passphrase) {
    const local = await this.#openPacket(cached.packet, keys, passphrase);
    return { ...local, source: 'local-cache', trusted: false, notice: 'Showing a local copy that the network could not confirm.' };
  }

  /**
   * Opens the local copy with no network access. Returns null when this device has none.
   * @param {string} walletAddress hex address @param {string} passphrase @param {{ onStep?: Function }} [options]
   */
  async readLocal(walletAddress, passphrase, { onStep } = {}) {
    assertPassphrase(passphrase);
    const keys = await this.#step(onStep, 'keys', () => this.#keysFor(walletAddress));
    return this.#step(onStep, 'local', async () => {
      const cached = await this.#cache.get(keys.publicKey);
      if (!cached) return null;
      const local = await this.#openPacket(cached.packet, keys, passphrase);
      return { ...local, ...localFields(cached), source: 'local-cache', trusted: false };
    });
  }

  /**
   * Compares the relay pointer with the local copy. Adopts newer network data and publishes only a forced local write.
   * @param {string} walletAddress hex address @param {string} passphrase @param {{ onStep?: Function }} [options]
   * @returns {Promise<{ state: 'synced' | 'remote-newer' | 'local-ahead' | 'local-only' | 'unreadable' | 'tombstoned' | 'none', vault?: unknown, cid?: string, revision?: number, updatedAt?: string, pending?: boolean, published?: boolean }>}
   */
  async reconcile(walletAddress, passphrase, { onStep } = {}) {
    assertPassphrase(passphrase);
    const keys = await this.#step(onStep, 'keys', () => this.#keysFor(walletAddress));
    const cached = await this.#cache.get(keys.publicKey);

    if (cached?.pending && cached.force) return this.#publishForced(keys, cached);

    let pointer;
    try {
      pointer = await this.#latestPointer(keys, onStep, { retry: true });
    } catch (error) {
      if (!cached || !(error instanceof VaultUnavailableError)) throw error;
      return { state: 'local-only', ...localFields(cached) };
    }
    if (pointer?.deleted) {
      if (cached?.pending) return { state: 'local-only', ...localFields(cached) };
      await this.#cache.delete(keys.publicKey);
      return { state: 'tombstoned' };
    }
    if (!pointer) {
      // No pointer was ever published. Keep a device copy rather than treating the relay as a deletion.
      if (!cached) return { state: 'none' };
      return { state: 'local-only', ...localFields(cached) };
    }

    let fetched;
    try {
      fetched = await this.#fetchPacket(pointer, onStep);
    } catch (error) {
      if (!cached || !TRANSIENT_ERRORS.some((ErrorType) => error instanceof ErrorType)) throw error;
      return { state: 'local-only', ...localFields(cached) };
    }
    const packet = fetched.bytes;
    let remote;
    try {
      remote = await this.#step(onStep, 'decrypt', () => this.#openPacket(packet, keys, passphrase));
    } catch (error) {
      if (!cached) throw error;
      return { state: 'unreadable', ...localFields(cached) };
    }
    const remoteFields = { storage: pointer.storage, locator: pointer.locator, cid: cidOf(pointer), revision: remote.revision, updatedAt: remote.updatedAt, retrieval: { gateway: fetched.gateway, dedicated: fetched.dedicated } };
    const remoteVersion = { revision: remote.revision, createdAt: pointer.createdAt };

    if (cached?.pending) {
      if (sameLocation(locationOf(cached), pointer)) {
        await this.#cache.put(keys.publicKey, { ...cached, pending: false });
        return { state: 'synced', vault: remote.vault, ...remoteFields };
      }
      if (compareVersions(cached, remoteVersion) > 0) return { state: 'local-ahead', ...localFields(cached) };
      return { state: 'local-only', ...localFields(cached) };
    }
    if (cached && compareVersions(cached, remoteVersion) > 0) return { state: 'local-ahead', ...localFields(cached) };
    await this.#cache.put(keys.publicKey, { storage: pointer.storage, locator: pointer.locator, packet, revision: remote.revision, updatedAt: remote.updatedAt, createdAt: pointer.createdAt, pending: false });
    const state = cached && compareVersions(cached, remoteVersion) < 0 ? 'remote-newer' : 'synced';
    return { state, vault: remote.vault, ...remoteFields };
  }

  /**
   * Publishes a device-only change once the network copy is confirmed older. Other states are returned unchanged.
   * @param {string} walletAddress hex address @param {string} passphrase @param {unknown} vault
   */
  async publishPending(walletAddress, passphrase, vault) {
    const result = await this.reconcile(walletAddress, passphrase);
    if (result.state !== 'local-ahead') return result;
    const published = await this.encryptAndPublish(vault, walletAddress, passphrase);
    return { state: 'synced', published: true, pending: false, storage: published.storage, locator: published.locator, cid: published.cid, revision: published.revision, updatedAt: published.updatedAt };
  }

  /** Publishes a forced local write. Falls back to local-only when relays are unreachable. */
  async #publishForced(keys, cached) {
    try {
      await this.#publishCached(keys, cached);
      return { state: 'synced', ...localFields({ ...cached, pending: false }), published: true };
    } catch (error) {
      if (error instanceof VaultUnavailableError) {
        return { state: 'local-only', ...localFields(cached) };
      }
      throw error;
    }
  }

  /** @param {{ secretKey: Uint8Array }} keys @param {{ storage?: string, locator?: string, cid?: string }} cached */
  async #publishCached(keys, cached) {
    const createdAt = Math.floor(this.#now() / 1000);
    const { storage, locator } = locationOf(cached);
    const event = buildPointerEvent({ storage, locator, secretKey: keys.secretKey, createdAt });
    await this.#pointers.publishPointer(event);
    await this.#cache.put(keys.publicKey, { ...cached, createdAt, pending: false, force: false });
  }

  /**
   * Reads the latest pointer. Resolves to null when none exists; emits the pointer step state.
   * @param {{ publicKey: string }} keys @param {Function | undefined} onStep @param {{ retry?: boolean }} [options]
   */
  async #latestPointer(keys, onStep, { retry = false } = {}) {
    onStep?.('pointer', 'pending');
    const fetch = async () => {
      const pointer = await this.#pointers.fetchLatestPointer(keys.publicKey);
      // A missing pointer is retried like a transient lookup, because relays may not have it yet.
      if (!pointer) throw new VaultNotFoundError();
      return pointer;
    };
    try {
      const pointer = await (retry ? this.#retry(fetch) : fetch());
      onStep?.('pointer', 'success');
      return pointer;
    } catch (error) {
      if (error instanceof VaultNotFoundError) {
        onStep?.('pointer', 'success');
        return null;
      }
      onStep?.('pointer', 'error');
      throw error;
    }
  }

  /**
   * Fetches the packet and reports the gateway that served it, or every failure, on the blob step.
   * @param {{ storage: string, locator: string }} pointer @param {Function | undefined} onStep
   * @returns {Promise<{ bytes: Uint8Array, gateway: string | null, dedicated: boolean }>}
   */
  async #fetchPacket(pointer, onStep) {
    onStep?.('blob', 'pending');
    try {
      const fetched = await this.#retry(() => this.#fetchFrom(pointer));
      onStep?.('blob', 'success', { gateway: fetched.gateway, dedicated: fetched.dedicated });
      return fetched;
    } catch (error) {
      onStep?.('blob', 'error', { failures: error?.failures ?? [] });
      throw error;
    }
  }

  /**
   * Reads the packet from the backend the pointer names. IPFS reports the serving gateway; other backends report none.
   * @param {{ storage: string, locator: string }} pointer
   */
  #fetchFrom({ storage, locator }) {
    if (storage === 'ipfs') {
      if (this.#ipfs.fetchBytesWithSource) return this.#ipfs.fetchBytesWithSource(locator);
      return this.#ipfs.fetchBytes(locator).then((bytes) => ({ bytes, gateway: null, dedicated: false }));
    }
    if (this.#objectStore?.id === storage) {
      return this.#objectStore.get(locator).then((bytes) => ({ bytes, gateway: null, dedicated: false }));
    }
    throw new VaultDataNotFoundError(`This vault is stored in ${storage}, which is not set up on this device.`);
  }

  /** @template T @param {Function | undefined} onStep @param {string} id @param {() => Promise<T>} task */
  async #step(onStep, id, task) {
    onStep?.(id, 'pending');
    try {
      const result = await task();
      onStep?.(id, 'success');
      return result;
    } catch (error) {
      onStep?.(id, 'error');
      throw error;
    }
  }

  /**
   * Returns the published revision and its location; revision 0 when no pointer or a tombstone exists.
   * Refuses to overwrite a vault this passphrase cannot open; other errors surface unchanged.
   */
  async #remoteVersion(keys, passphrase) {
    const pointer = await this.#pointers.fetchLatestPointer(keys.publicKey);
    if (!pointer || pointer.deleted) return { revision: 0, location: null };
    // A missing pointer target is not treated as empty; overwriting could lose the vault during a gateway outage.
    const { bytes: packet } = await this.#fetchFrom(pointer);
    try {
      const { revision } = await this.#openPacket(packet, keys, passphrase);
      return { revision, location: locationOf(pointer) };
    } catch (error) {
      if (error instanceof WrongPassphraseError) {
        throw new VaultPublishError('This wallet already has a vault that this passphrase cannot open. Use the original passphrase.');
      }
      throw error;
    }
  }

  /**
   * Opens a vault by its CID through public gateways, without the Nostr pointer or any write.
   * @param {string} walletAddress hex address @param {string} passphrase @param {string} cid
   */
  async recoverByCid(walletAddress, passphrase, cid) {
    assertPassphrase(passphrase);
    const keys = await this.#keysFor(walletAddress);
    const packet = await this.#ipfs.fetchBytes(String(cid).trim());
    const recovered = await this.#openPacket(packet, keys, passphrase);
    return { ...recovered, cid: String(cid).trim(), source: 'ipfs-recovery', trusted: false, notice: 'Recovered by CID. The Nostr pointer was not checked.' };
  }

  /** @param {Uint8Array} packet @param {{ publicKey: string, kem: { secretKey: Uint8Array } }} keys @param {string} passphrase */
  async #openPacket(packet, keys, passphrase) {
    const plaintext = await openPayload({
      identity: keys.publicKey,
      packet,
      passphrase,
      kemSecretKey: keys.kem.secretKey,
    });
    const parsed = JSON.parse(new TextDecoder().decode(plaintext));
    if (parsed?.schema !== PLAINTEXT_SCHEMA || !Number.isSafeInteger(parsed.revision) || parsed.revision < 1) {
      throw new Error('Unsupported vault file.');
    }
    return { vault: parsed.vault, revision: parsed.revision, updatedAt: parsed.updatedAt };
  }

  /** @param {() => Promise<T>} operation @template T */
  async #retry(operation) {
    for (let attempt = 0; ; attempt += 1) {
      try {
        return await operation();
      } catch (error) {
        const transient = TRANSIENT_ERRORS.some((ErrorType) => error instanceof ErrorType);
        if (!transient || attempt >= this.#retryDelaysMs.length) throw error;
        await new Promise((resolve) => setTimeout(resolve, this.#retryDelaysMs[attempt]));
      }
    }
  }

  /** Zeroes in-memory key material. Operations already holding keys finish with them; the next call re-derives. */
  async lock() {
    const pending = [...this.#keys.values()];
    this.#keys.clear();
    for (const promise of pending) {
      const keys = await promise.catch(() => null);
      if (keys) wipe(keys.secretKey, keys.kem.secretKey);
    }
  }

  /** Locks and rejects all later operations on this instance. */
  async destroy() {
    this.#destroyed = true;
    await this.lock();
  }

  /** @param {string} walletAddress */
  #keysFor(walletAddress) {
    if (this.#destroyed) throw new Error('This vault session has been destroyed.');
    if (!this.#keys.has(walletAddress)) {
      const pending = this.#deriveKeys(walletAddress);
      this.#keys.set(walletAddress, pending);
      pending.catch(() => {
        if (this.#keys.get(walletAddress) === pending) this.#keys.delete(walletAddress);
      });
    }
    return this.#keys.get(walletAddress);
  }

  /** @param {string} walletAddress */
  async #deriveKeys(walletAddress) {
    const bech32 = bech32FromAddress(walletAddress);
    const message = vaultKeyMessage(bech32);
    const signature = await this.#signer.signData(bech32, challengePayloadHex(message));
    verifyChallengeSignature({ address: walletAddress, message, expiresAt: Infinity, signature });
    const walletSignature = decodeCbor(bytesFromHex(signature.signature))[COSE_SIGNATURE_INDEX];
    const root = await deriveVaultRoot(walletSignature);
    wipe(walletSignature);
    try {
      const nostr = await deriveNostrKeys(root);
      const kem = await deriveKemKeyPair(root);
      return { secretKey: nostr.secretKey, publicKey: nostr.publicKey, kem };
    } finally {
      wipe(root);
    }
  }
}

/**
 * Orders two versions of one vault. Positive when the first is newer.
 * The sealed revision decides. The Nostr pointer time breaks a tie between devices that wrote the same revision.
 * @param {{ revision: number, createdAt?: number }} local @param {{ revision: number, createdAt?: number }} remote
 */
function compareVersions(local, remote) {
  if (local.revision !== remote.revision) return local.revision - remote.revision;
  return (local.createdAt ?? 0) - (remote.createdAt ?? 0);
}

/** @param {{ cid: string, revision: number, updatedAt: string, pending?: boolean }} cached */
function localFields(cached) {
  const location = locationOf(cached);
  return { ...location, cid: cidOf(location), revision: cached.revision, updatedAt: cached.updatedAt, pending: Boolean(cached.pending) };
}

/** @param {unknown} passphrase */
function assertPassphrase(passphrase) {
  if (typeof passphrase !== 'string' || passphrase.length < MIN_PASSPHRASE_LENGTH) {
    throw new Error(`Passphrase must be at least ${MIN_PASSPHRASE_LENGTH} characters.`);
  }
}
