// Device-only remote pinning settings. Stored in localStorage, never in the encrypted vault or build-time PUBLIC_* values.
const KEY = 'closeby-pin-service';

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

/** @returns {{ endpoint: string, token: string } | null} */
export function readPinConfig(storage = globalThis.localStorage) {
  if (!storage) return null;
  const raw = storage.getItem(KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed?.endpoint || !parsed?.token) return null;
    return { endpoint: normalizePinEndpoint(parsed.endpoint), token: String(parsed.token) };
  } catch {
    return null;
  }
}

/** @param {{ endpoint: string, token: string }} config */
export function writePinConfig(config, storage = globalThis.localStorage) {
  if (!storage) throw new Error('Local storage is not available in this browser.');
  const endpoint = normalizePinEndpoint(config.endpoint);
  const token = String(config.token ?? '').trim();
  if (!token) throw new Error('Enter the pinning access token.');
  storage.setItem(KEY, JSON.stringify({ endpoint, token }));
  return { endpoint, token };
}

export function clearPinConfig(storage = globalThis.localStorage) {
  storage?.removeItem(KEY);
}
