// Client for the IPFS Pinning Service API (POST /pins, GET /pins, DELETE /pins/{requestid}), one client per configured service.
import { readPinServices } from './pin-settings.js';

const TIMEOUT_MS = 10000;
const ACTIVE_STATUSES = 'queued,pinning,pinned,failed';
const BODY_EXCERPT_LIMIT = 200;

export class PinServiceError extends Error {
  /** @param {{ message: string, status?: number | null, body?: string, hint?: string }} details */
  constructor({ message, status = null, body = '', hint = '' }) {
    super(message);
    this.name = 'PinServiceError';
    this.status = status;
    this.body = body;
    this.hint = hint;
  }
}

/** Logs only in the Vite dev server; import.meta.env is undefined under plain Node. */
function devLog(...args) {
  if (import.meta.env?.DEV) console.warn('[closeby pinning]', ...args);
}

export function excerpt(text) {
  return String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, BODY_EXCERPT_LIMIT);
}

/** @returns {string} a hint for the user, or an empty string when nothing specific applies */
export function hintForFailure(status, body = '') {
  if (/jwt/i.test(body)) return 'This service expects a JWT as the access token. Pinata: create an API key and use its JWT.';
  if (status === 401 || status === 403) return 'The access token was rejected. Check that it is current and allows pinning.';
  if (status === 404) return 'The endpoint path was not found. Use the service root (for example .../psa or .../v1/ipfs), not a path ending in /pins.';
  if (status === 429) return 'The service is rate limiting requests. Try again later.';
  if (status >= 500) return 'The service had an internal error. Try again later.';
  return '';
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
    } catch (error) {
      const timedOut = error?.name === 'TimeoutError' || error?.name === 'AbortError';
      throw new PinServiceError({
        message: timedOut ? 'The pinning service timed out.' : 'The pinning service could not be reached.',
        hint: timedOut ? 'Try again later.' : 'Check the endpoint and your connection. Browsers also report CORS blocks this way.',
      });
    }
    if (!response.ok) {
      const body = excerpt(await response.text().catch(() => ''));
      throw new PinServiceError({
        message: `The pinning service returned HTTP ${response.status}.`,
        status: response.status,
        body,
        hint: hintForFailure(response.status, body),
      });
    }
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
      if (body.status === 'failed') {
        throw new PinServiceError({
          message: 'The pinning service marked this CID as failed.',
          hint: 'The request was accepted but the pin failed. Check the provider dashboard for this CID.',
        });
      }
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
 * Maps per-service results to one aggregate state for the publish result.
 * @param {Array<{ state: string }>} services
 * @returns {{ state: 'not-configured' | 'pinned' | 'queued' | 'partial' | 'failed', services: any[] }}
 */
export function summarizePins(services) {
  if (services.length === 0) return { state: 'not-configured', services };
  const failed = services.filter((service) => service.state === 'failed').length;
  let state;
  if (failed === services.length) state = 'failed';
  else if (failed > 0) state = 'partial';
  else if (services.every((service) => service.state === 'pinned')) state = 'pinned';
  else state = 'queued';
  return { state, services };
}

/** @param {{ state: string, name?: string, message?: string } | undefined} pin */
export function describePinSummary(pin) {
  switch (pin?.state) {
    case 'pinned':
      return 'Pinned to every enabled service.';
    case 'queued':
      return 'Pin requested; it may take a moment to finish.';
    case 'partial':
      return 'Pinned to some services, but at least one failed. Check the pinning list for details.';
    case 'failed':
      return 'Remote pinning failed on every enabled service. Other devices may not be able to load this vault until it is pinned.';
    default:
      return 'No pinning service is enabled. Other devices may not be able to load this vault until another node pins it.';
  }
}

/** Builds a per-service failure record for the diagnostics list. */
export function failureRecord(service, error) {
  const isServiceError = error instanceof PinServiceError;
  return {
    id: service.id,
    name: service.name,
    state: 'failed',
    message: isServiceError ? error.message : 'Remote pinning failed.',
    httpStatus: isServiceError ? error.status : null,
    body: isServiceError ? error.body : '',
    hint: isServiceError ? error.hint : '',
  };
}

/**
 * Pins and unpins across every enabled service. Reads settings on each call and never throws.
 * @param {{ readServices?: () => Array<{ id: string, name: string, endpoint: string, token: string, enabled: boolean }>, fetchFn?: typeof fetch, log?: (...args: any[]) => void }} [options]
 */
export function createRemotePinner({ readServices = () => readPinServices(), fetchFn, log = devLog } = {}) {
  const enabledServices = (skipIds) => readServices().filter((service) => service.enabled && !skipIds.includes(service.id));

  async function forEachService(operation, skipIds = []) {
    return Promise.all(enabledServices(skipIds).map(async (service) => {
      const client = createPinningClient({ endpoint: service.endpoint, token: service.token, fetchFn });
      try {
        return { id: service.id, name: service.name, ...(await operation(client)) };
      } catch (error) {
        const record = failureRecord(service, error);
        log(`${service.name} (${service.endpoint}) failed: ${record.message}`, { status: record.httpStatus, body: record.body, hint: record.hint });
        return record;
      }
    }));
  }

  return {
    /** @param {string} cid @param {{ skipIds?: string[] }} [options] Services that already hold the file, such as the upload target. @returns {Promise<{ state: string, services: any[] }>} */
    async pin(cid, { skipIds = [] } = {}) {
      const services = await forEachService(async (client) => {
        const { status } = await client.pin(cid);
        return { state: status === 'pinned' ? 'pinned' : 'queued', status, message: '', hint: '', httpStatus: null, body: '' };
      }, skipIds);
      return summarizePins(services);
    },
    /** Best-effort: removes the CID's pins from each enabled service. */
    async unpin(cid) {
      const services = await forEachService(async (client) => {
        await client.unpin(cid);
        return { state: 'removed', message: '', hint: '', httpStatus: null, body: '' };
      });
      return { services };
    },
  };
}
