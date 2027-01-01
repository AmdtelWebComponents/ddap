// Cloudflare R2 through its S3 API, signed with SigV4 (aws4fetch). Stores encrypted packets only.
import { AwsClient } from 'aws4fetch';
import { VaultDataNotFoundError, VaultPublishError, VaultUnavailableError } from './vault-errors.js';

export const R2_STORAGE_ID = 'r2';
const OBJECT_PREFIX = 'vaults/';
const OBJECT_KEY_PATTERN = /^vaults\/[0-9a-f]{64}\.bin$/;
const R2_HOST_SUFFIX = '.r2.cloudflarestorage.com';

/** @param {string} endpoint @returns {boolean} true when the endpoint is an https Cloudflare R2 S3 host */
export function isR2Endpoint(endpoint) {
  try {
    const url = new URL(endpoint);
    return url.protocol === 'https:' && url.hostname.endsWith(R2_HOST_SUFFIX);
  } catch {
    return false;
  }
}

/** @param {Uint8Array} bytes */
async function contentKey(bytes) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  const hex = Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${OBJECT_PREFIX}${hex}.bin`;
}

/**
 * Object keys are the SHA-256 of the encrypted packet, so the bucket reveals no wallet address or profile data.
 * @param {{
 *   endpoint: string,
 *   bucket: string,
 *   accessKeyId: string,
 *   secretAccessKey: string,
 *   fetchFn?: (request: Request) => Promise<Response>,
 * }} options
 * endpoint is https://<account-id>.r2.cloudflarestorage.com. Credentials stay on this device.
 */
export function createR2Store({ endpoint, bucket, accessKeyId, secretAccessKey, region = 'auto', fetchFn = (request) => fetch(request) }) {
  const base = String(endpoint ?? '').trim().replace(/\/+$/, '');
  if (!base.startsWith('https://')) throw new Error('The R2 endpoint must start with https://.');
  if (!isR2Endpoint(base)) throw new Error('The R2 endpoint must be a *.r2.cloudflarestorage.com address.');
  if (!bucket || !accessKeyId || !secretAccessKey) throw new Error('R2 needs a bucket, an access key ID, and a secret access key.');
  const client = new AwsClient({ accessKeyId, secretAccessKey, service: 's3', region });
  const urlFor = (key) => `${base}/${encodeURIComponent(bucket)}/${key}`;

  return {
    id: R2_STORAGE_ID,

    /**
     * Stores the packet and returns its locator (the object key).
     * @param {Uint8Array} bytes
     * @returns {Promise<string>}
     */
    async put(bytes) {
      const key = await contentKey(bytes);
      const request = await client.sign(urlFor(key), {
        method: 'PUT',
        body: bytes,
        headers: { 'content-type': 'application/octet-stream' },
      });
      const response = await fetchFn(request).catch(() => {
        throw new VaultPublishError('Could not reach Cloudflare R2. Check the network and the endpoint.');
      });
      if (!response.ok) {
        throw new VaultPublishError(`Cloudflare R2 rejected the upload (HTTP ${response.status}). Check the access key, bucket, and CORS policy.`);
      }
      return key;
    },

    /**
     * @param {string} locator object key from a pointer
     * @returns {Promise<Uint8Array>}
     */
    async get(locator) {
      if (typeof locator !== 'string' || !OBJECT_KEY_PATTERN.test(locator)) {
        throw new VaultDataNotFoundError('The R2 locator is not a vault object.');
      }
      const request = await client.sign(urlFor(locator), { method: 'GET' });
      const response = await fetchFn(request).catch(() => {
        throw new VaultUnavailableError('Could not reach Cloudflare R2. Try again later.');
      });
      if (response.status === 404) throw new VaultDataNotFoundError('Vault data not found in Cloudflare R2.');
      if (!response.ok) throw new VaultUnavailableError(`Cloudflare R2 returned HTTP ${response.status}.`);
      return new Uint8Array(await response.arrayBuffer());
    },

    /**
     * Removes a superseded vault object. A missing object counts as removed.
     * @param {string} locator object key from a pointer
     */
    async delete(locator) {
      if (typeof locator !== 'string' || !OBJECT_KEY_PATTERN.test(locator)) {
        throw new VaultDataNotFoundError('The R2 locator is not a vault object.');
      }
      const request = await client.sign(urlFor(locator), { method: 'DELETE' });
      const response = await fetchFn(request).catch(() => {
        throw new VaultPublishError('Could not reach Cloudflare R2 to remove an old revision.');
      });
      if (response.status === 404) return;
      if (!response.ok) throw new VaultPublishError(`Cloudflare R2 could not remove an old revision (HTTP ${response.status}).`);
    },
  };
}
