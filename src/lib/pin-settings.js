// Device-only remote pinning services. Stored in localStorage, never in the encrypted vault or build-time PUBLIC_* values.
const KEY = 'closeby-pin-services';

/** Service roots only; the client appends /pins. Tokens are entered by the user. */
export const PIN_PRESETS = Object.freeze([
  { id: 'pinata', name: 'Pinata', endpoint: 'https://api.pinata.cloud/psa', tokenHint: 'JWT from an API key' },
  { id: 'filebase', name: 'Filebase', endpoint: 'https://api.filebase.io/v1/ipfs', tokenHint: 'Access token for one bucket' },
]);

/**
 * @param {string} endpoint
 * @returns {string} normalized endpoint without a trailing slash
 */
export function normalizePinEndpoint(endpoint) {
  const url = new URL(String(endpoint ?? '').trim());
  if (url.protocol !== 'https:') throw new Error('The pinning endpoint must use https://.');
  if (url.username || url.password || url.search || url.hash) {
    throw new Error('The pinning endpoint must not include credentials, a query, or a fragment.');
  }
  return url.toString().replace(/\/+$/, '');
}

/**
 * @typedef {{ id: string, name: string, endpoint: string, token: string, enabled: boolean }} PinService
 */

function newId() {
  return globalThis.crypto.randomUUID();
}

/** @returns {PinService | null} null when the stored entry is unusable */
function toService(entry) {
  try {
    if (!entry?.id || !entry?.token) return null;
    const endpoint = normalizePinEndpoint(entry.endpoint);
    return {
      id: String(entry.id),
      name: String(entry.name || new URL(endpoint).host),
      endpoint,
      token: String(entry.token),
      enabled: entry.enabled !== false,
    };
  } catch {
    return null;
  }
}

/** @returns {PinService[]} */
export function readPinServices(storage = globalThis.localStorage) {
  if (!storage) return [];
  const raw = storage.getItem(KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((entry) => {
      const service = toService(entry);
      return service ? [service] : [];
    });
  } catch {
    return [];
  }
}

/** @param {PinService[]} services */
export function writePinServices(services, storage = globalThis.localStorage) {
  if (!storage) throw new Error('Local storage is not available in this browser.');
  storage.setItem(KEY, JSON.stringify(services));
}

/**
 * @param {{ name?: string, endpoint: string, token: string }} input
 * @returns {PinService[]} the updated list
 */
export function addPinService({ name, endpoint, token }, storage = globalThis.localStorage) {
  const normalized = normalizePinEndpoint(endpoint);
  if (new URL(normalized).pathname.endsWith('/pins')) {
    throw new Error('Use the service root (for example .../psa), not a path ending in /pins. The app adds /pins itself.');
  }
  const secret = String(token ?? '').trim();
  if (!secret) throw new Error('Enter the access token.');
  const service = {
    id: newId(),
    name: String(name ?? '').trim().slice(0, 40) || new URL(normalized).host,
    endpoint: normalized,
    token: secret,
    enabled: true,
  };
  const services = [...readPinServices(storage), service];
  writePinServices(services, storage);
  return services;
}

/** @returns {PinService[]} the updated list */
export function setPinServiceEnabled(id, enabled, storage = globalThis.localStorage) {
  const services = readPinServices(storage).map((service) => (service.id === id ? { ...service, enabled } : service));
  writePinServices(services, storage);
  return services;
}

/** @returns {PinService[]} the updated list */
export function removePinService(id, storage = globalThis.localStorage) {
  const services = readPinServices(storage).filter((service) => service.id !== id);
  writePinServices(services, storage);
  return services;
}

export function clearPinServices(storage = globalThis.localStorage) {
  storage?.removeItem(KEY);
}
