import { create } from 'ipfs-http-client';
import { IPFS_API_URL, IPFS_GATEWAY_URL } from './config.js';
import { VaultDataNotFoundError, VaultPublishError } from './vault-errors.js';

export const DEFAULT_GATEWAY = IPFS_GATEWAY_URL;

// Public gateways are read-only; tried in order after the configured gateway.
export const FALLBACK_GATEWAYS = ['https://ipfs.io', 'https://dweb.link', 'https://w3s.link', 'https://gateway.pinata.cloud'];
const GATEWAY_TIMEOUT_MS = 20000;

/** @returns {string[]} the configured gateway first, then fallbacks, without duplicates */
export function gatewayOrder(gateway = DEFAULT_GATEWAY) {
  return [...new Set([gateway, ...FALLBACK_GATEWAYS].map((url) => url.replace(/\/+$/, '')))];
}

/**
 * Writes go through an operator-run Kubo API; public gateways are read-only.
 * @param {{ apiUrl?: string, gateway?: string, client?: { add: Function }, fetchFn?: typeof fetch }} [options]
 */
export function createIpfsStore({
  apiUrl = IPFS_API_URL,
  gateway = DEFAULT_GATEWAY,
  client = apiUrl ? create({ url: apiUrl }) : null,
  fetchFn = fetch,
} = {}) {
  const gateways = gatewayOrder(gateway);
  return {
    /** @param {Uint8Array} bytes @returns {Promise<string>} CIDv1 */
    async add(bytes) {
      if (!client) throw new VaultPublishError('No IPFS node is configured. Set an IPFS API URL to save your vault.');
      try {
        const { cid } = await client.add(bytes, { cidVersion: 1, pin: true });
        return cid.toString();
      } catch {
        throw new VaultPublishError('The IPFS node rejected the vault upload.');
      }
    },
    /** Tries each gateway in order and returns the first successful body. @param {string} cid @returns {Promise<Uint8Array>} */
    async fetchBytes(cid) {
      for (const base of gateways) {
        try {
          const response = await fetchFn(`${base}/ipfs/${cid}`, { signal: AbortSignal.timeout(GATEWAY_TIMEOUT_MS) });
          if (response.ok) return new Uint8Array(await response.arrayBuffer());
        } catch {
          // Try the next gateway.
        }
      }
      throw new VaultDataNotFoundError();
    },
    /** @param {string} cid Removes only this node's pin; other nodes may still hold the block. */
    async unpin(cid) {
      if (!client) return;
      await client.pin.rm(cid);
    },
  };
}
