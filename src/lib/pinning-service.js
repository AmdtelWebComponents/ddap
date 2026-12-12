// Minimal client for the IPFS Pinning Service API (POST /pins, GET /pins, DELETE /pins/{requestid}).
import { readPinConfig } from './pin-settings.js';

const TIMEOUT_MS = 10000;
const ACTIVE_STATUSES = 'queued,pinning,pinned,failed';

export class PinServiceError extends Error {
  constructor(message) {
    super(message);
    this.name = 'PinServiceError';
  }
}

/**
 * @param {{ endpoint: string, token: string, fetchFn?: typeof fetch, timeoutMs?: number }} options
 */
export function createPinningClient({ endpoint, token, fetchFn = fetch, timeoutMs = TIMEOUT_MS }) {
  const base = endpoint.replace(/\/+$/, '');
  const headers = { Authorization: `Bearer ${token}` };

  async function request(path, init = {}) {
    let response;
    try {
      response = await fetchFn(`${base}${path}`, {
        ...init,
        headers: { ...headers, ...init.headers },
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      throw new PinServiceError('The pinning service could not be reached.');
    }
    if (!response.ok) throw new PinServiceError(`The pinning service returned HTTP ${response.status}.`);
    return response;
  }

  return {
    /** @param {string} cid @returns {Promise<{ requestId: string, status: string }>} */
    async pin(cid) {
      const response = await request('/pins', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cid }),
      });
      const body = await response.json().catch(() => ({}));
      if (body.status === 'failed') throw new PinServiceError('The pinning service rejected this CID.');
      return { requestId: String(body.requestid ?? ''), status: String(body.status ?? 'queued') };
    },

    /** Removes every pin request for this CID. Other pinning services are unaffected. */
    async unpin(cid) {
      const listed = await request(`/pins?cid=${encodeURIComponent(cid)}&status=${ACTIVE_STATUSES}`);
      const body = await listed.json().catch(() => ({}));
      for (const result of body.results ?? []) {
        await request(`/pins/${encodeURIComponent(result.requestid)}`, { method: 'DELETE' });
      }
    },
  };
}

/**
 * Short user-facing status for the pin result returned by VaultStorageService.
 * @param {{ state: string, message?: string } | undefined} pin
 */
export function describePinState(pin) {
  switch (pin?.state) {
    case 'pinned':
      return 'Pinned remotely.';
    case 'queued':
      return 'Remote pin requested; it may take a moment to finish.';
    case 'failed':
      return `Remote pin failed (${pin.message ?? 'unknown error'}). Other devices may not be able to load this vault.`;
    default:
      return 'Not pinned remotely. Other devices may not be able to load this vault until another node pins it.';
  }
}

/**
 * Reads the device pinning settings on every call, so changes apply without reconnecting.
 * Resolves to null from pin() and unpin() when no service is configured.
 * @param {{ readConfig?: () => ({ endpoint: string, token: string } | null), fetchFn?: typeof fetch }} [options]
 */
export function createRemotePinner({ readConfig = () => readPinConfig(), fetchFn } = {}) {
  const clientFor = () => {
    const config = readConfig();
    return config ? createPinningClient({ ...config, fetchFn }) : null;
  };
  return {
    async pin(cid) {
      const client = clientFor();
      return client ? client.pin(cid) : null;
    },
    async unpin(cid) {
      const client = clientFor();
      if (client) await client.unpin(cid);
    },
  };
}
