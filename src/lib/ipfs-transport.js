import { create } from 'ipfs-http-client';
import { IPFS_API_URL, IPFS_GATEWAY_URL } from './config.js';
import { VaultDataNotFoundError, VaultPublishError } from './vault-errors.js';

// Public gateways are read-only; uploads need an operator-run Kubo API (PUBLIC_IPFS_API_URL).
export const DEFAULT_GATEWAY = IPFS_GATEWAY_URL;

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
    /** @param {string} cid @returns {Promise<Uint8Array>} */
    async fetchBytes(cid) {
      let response;
      try {
        response = await fetchFn(`${gateway}/ipfs/${cid}`);
      } catch {
        throw new VaultDataNotFoundError();
      }
      if (!response.ok) throw new VaultDataNotFoundError();
      return new Uint8Array(await response.arrayBuffer());
    },
    /** @param {string} cid Removes only this node's pin; other nodes may still hold the block. */
    async unpin(cid) {
      if (!client) return;
      await client.pin.rm(cid);
    },
  };
}
