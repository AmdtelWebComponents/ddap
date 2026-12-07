// Encrypts vault payloads to IPFS and points a signed Nostr event at them; resolves the reverse path.
import { bech32FromAddress, bytesFromHex, challengePayloadHex, verifyChallengeSignature } from './cardano-auth.js';
import { decodeCbor } from './cbor.js';
import { utf8 } from './bytes.js';
import { buildPointerEvent } from './nostr-pointer.js';
import { deriveKemKeyPair, openPayload, sealPayload } from './pq-vault.js';
import { createMemoryVaultCache } from './vault-cache.js';
import { deriveNostrKeys, deriveVaultRoot } from './vault-keys.js';
import { MIN_PASSPHRASE_LENGTH } from './vault-crypto.js';
import {
  VaultDataNotFoundError,
  VaultNotFoundError,
  VaultPublishError,
  VaultUnavailableError,
} from './vault-errors.js';

const PLAINTEXT_SCHEMA = 1;
const KEY_MESSAGE_TITLE = 'Closeby vault key v1';
const COSE_SIGNATURE_INDEX = 3;
const DEFAULT_RETRY_DELAYS_MS = [500, 1000, 2000];
const TRANSIENT_ERRORS = [VaultNotFoundError, VaultDataNotFoundError, VaultUnavailableError];

export class VaultStorageService {
  #signer;
  #pointers;
  #ipfs;
  #cache;
  #now;
  #retryDelaysMs;
  #keys = new Map();

  /**
   * @param {{
   *   signer: { signData(address: string, payloadHex: string): Promise<{ signature: string, key: string }> },
   *   pointers: ReturnType<import('./nostr-pointer.js').createNostrPointerStore>,
   *   ipfs: ReturnType<import('./ipfs-transport.js').createIpfsStore>,
   *   cache?: { get(key: string): Promise<any>, put(key: string, entry: any): Promise<void> },
   *   now?: () => number,
   *   retryDelaysMs?: number[],
   * }} options
   */
  constructor({
    signer,
    pointers,
    ipfs,
    cache = createMemoryVaultCache(),
    now = Date.now,
    retryDelaysMs = DEFAULT_RETRY_DELAYS_MS,
  }) {
    this.#signer = signer;
    this.#pointers = pointers;
    this.#ipfs = ipfs;
    this.#cache = cache;
    this.#now = now;
    this.#retryDelaysMs = retryDelaysMs;
  }

  /**
   * @param {unknown} vault @param {string} walletAddress hex address @param {string} passphrase
   */
  async encryptAndPublish(vault, walletAddress, passphrase) {
    assertPassphrase(passphrase);
    const keys = await this.#keysFor(walletAddress);
    const remoteRevision = await this.#remoteRevision(keys, passphrase);
    const cached = await this.#cache.get(keys.publicKey);
    const revision = Math.max(remoteRevision, cached?.revision ?? 0) + 1;
    const updatedAt = new Date(this.#now()).toISOString();

    const packet = await sealPayload({
      identity: keys.publicKey,
      plaintext: utf8(JSON.stringify({ schema: PLAINTEXT_SCHEMA, revision, updatedAt, vault })),
      passphrase,
      kemPublicKey: keys.kem.publicKey,
    });
    const cid = await this.#ipfs.add(packet);
    // Stored locally before the relay write so a failed publish keeps the encrypted copy.
    await this.#cache.put(keys.publicKey, { cid, packet, revision, updatedAt, pending: true });

    const event = buildPointerEvent({ cid, secretKey: keys.secretKey, createdAt: Math.floor(this.#now() / 1000) });
    await this.#pointers.publishPointer(event);
    await this.#cache.put(keys.publicKey, { cid, packet, revision, updatedAt, pending: false });
    return { npub: keys.publicKey, cid, revision, updatedAt, eventId: event.id };
  }

  /**
   * Finds the wallet's latest pointer, fetches and decrypts it, and falls back to the local copy (untrusted) when the network fails.
   * @param {string} walletAddress hex address @param {string} passphrase
   */
  async resolveAndDecrypt(walletAddress, passphrase) {
    assertPassphrase(passphrase);
    const keys = await this.#keysFor(walletAddress);
    const cached = await this.#cache.get(keys.publicKey);

    let pointer;
    let packet;
    try {
      pointer = await this.#retry(() => this.#pointers.fetchLatestPointer(keys.publicKey));
      packet = await this.#retry(() => this.#ipfs.fetchBytes(pointer.cid));
    } catch (error) {
      if (!cached || !TRANSIENT_ERRORS.some((ErrorType) => error instanceof ErrorType)) throw error;
      const local = await this.#openPacket(cached.packet, keys, passphrase);
      return { ...local, source: 'local-cache', trusted: false, notice: 'Showing a local copy that the network could not confirm.' };
    }

    const remote = await this.#openPacket(packet, keys, passphrase);
    if (cached && cached.revision > remote.revision) {
      const local = await this.#openPacket(cached.packet, keys, passphrase);
      return {
        ...local,
        source: 'local-cache',
        trusted: false,
        notice: 'The network copy is older than this device. Showing the newer local copy until it propagates.',
      };
    }
    if (!cached || cached.revision < remote.revision) {
      await this.#cache.put(keys.publicKey, { cid: pointer.cid, packet, revision: remote.revision, updatedAt: remote.updatedAt, pending: false });
    }
    return { ...remote, cid: pointer.cid, source: 'nostr-ipfs', trusted: true };
  }

  /** Returns the published revision, or 0 when no pointer exists. Refuses to overwrite a vault this passphrase cannot open. */
  async #remoteRevision(keys, passphrase) {
    let pointer;
    try {
      pointer = await this.#pointers.fetchLatestPointer(keys.publicKey);
    } catch (error) {
      if (error instanceof VaultNotFoundError) return 0;
      throw error;
    }
    // A missing pointer target is not treated as empty; overwriting could lose the vault during a gateway outage.
    const packet = await this.#ipfs.fetchBytes(pointer.cid);
    try {
      return (await this.#openPacket(packet, keys, passphrase)).revision;
    } catch {
      throw new VaultPublishError('This wallet already has a vault that this passphrase cannot open. Use the original passphrase.');
    }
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

  /** @param {string} walletAddress */
  #keysFor(walletAddress) {
    if (!this.#keys.has(walletAddress)) {
      const pending = this.#deriveKeys(walletAddress);
      this.#keys.set(walletAddress, pending);
      pending.catch(() => this.#keys.delete(walletAddress));
    }
    return this.#keys.get(walletAddress);
  }

  /** @param {string} walletAddress */
  async #deriveKeys(walletAddress) {
    const bech32 = bech32FromAddress(walletAddress);
    const message = `${KEY_MESSAGE_TITLE}\nAddress: ${bech32}`;
    const signature = await this.#signer.signData(bech32, challengePayloadHex(message));
    verifyChallengeSignature({ address: walletAddress, message, expiresAt: Infinity, signature });
    const walletSignature = decodeCbor(bytesFromHex(signature.signature))[COSE_SIGNATURE_INDEX];
    const root = await deriveVaultRoot(walletSignature);
    const nostr = await deriveNostrKeys(root);
    return { secretKey: nostr.secretKey, publicKey: nostr.publicKey, kem: await deriveKemKeyPair(root) };
  }
}

/** @param {unknown} passphrase */
function assertPassphrase(passphrase) {
  if (typeof passphrase !== 'string' || passphrase.length < MIN_PASSPHRASE_LENGTH) {
    throw new Error(`Passphrase must be at least ${MIN_PASSPHRASE_LENGTH} characters.`);
  }
}
