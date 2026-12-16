import { create } from 'ipfs-http-client';
import { IPFS_API_URL, IPFS_GATEWAY_URL } from './config.js';
import { VaultDataNotFoundError, VaultPublishError } from './vault-errors.js';

export const DEFAULT_GATEWAY = IPFS_GATEWAY_URL;

// Public gateways are read-only and often refuse browser origins (CORS) or rate limit; tried last.
export const FALLBACK_GATEWAYS = ['https://ipfs.io', 'https://dweb.link', 'https://w3s.link', 'https://gateway.pinata.cloud'];
const GATEWAY_TIMEOUT_MS = 20000;

/** @param {string} url */
export function isDedicatedGateway(url) {
  try {
    return new URL(url).hostname.endsWith('.mypinata.cloud');
  } catch {
    return false;
  }
}

/**
 * @param {string | string[]} [gateways] comma-separated URLs or a list
 * @returns {string[]} dedicated gateways, other configured gateways, then public fallbacks; no duplicates
 */
export function gatewayOrder(gateways = DEFAULT_GATEWAY) {
  const configured = (Array.isArray(gateways) ? gateways : String(gateways).split(','))
    .map((url) => url.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  return [...new Set([
    ...configured.filter(isDedicatedGateway),
    ...configured.filter((url) => !isDedicatedGateway(url)),
    ...FALLBACK_GATEWAYS,
  ])];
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

  /**
   * Tries each gateway in order. Resolves with the first good body and the gateway that served it.
   * @param {string} cid
   * @returns {Promise<{ bytes: Uint8Array, gateway: string, dedicated: boolean }>}
   */
  async function fetchFromGateways(cid) {
    const failures = [];
    for (const base of gateways) {
      try {
        const response = await fetchFn(`${base}/ipfs/${cid}`, { signal: AbortSignal.timeout(GATEWAY_TIMEOUT_MS) });
        if (response.ok) {
          return { bytes: new Uint8Array(await response.arrayBuffer()), gateway: base, dedicated: isDedicatedGateway(base) };
        }
        failures.push({ gateway: base, reason: `HTTP ${response.status}` });
      } catch (error) {
        failures.push({ gateway: base, reason: error?.message || 'request failed' });
      }
      console.warn(`Gateway ${base} failed for ${cid}: ${failures.at(-1).reason}`);
    }
    const error = new VaultDataNotFoundError();
    error.failures = failures;
    throw error;
  }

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
      return (await fetchFromGateways(cid)).bytes;
    },
    /** @param {string} cid @returns {Promise<{ bytes: Uint8Array, gateway: string, dedicated: boolean }>} */
    fetchBytesWithSource: fetchFromGateways,
    /** @param {string} cid Removes only this node's pin; other nodes may still hold the block. */
    async unpin(cid) {
      if (!client) return;
      await client.pin.rm(cid);
    },
  };
}
