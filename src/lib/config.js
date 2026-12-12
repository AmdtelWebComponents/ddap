// Runtime settings. In the browser they come from Astro/Vite PUBLIC_* variables;
// in Node (tests, scripts) they come from process.env. Never put secrets here.

const DEFAULT_NOSTR_RELAYS = ['wss://nostr.mom', 'wss://relay.damus.io', 'wss://nos.lol', 'wss://relay.nostr.band'];

/** @param {string} name */
function readSetting(name) {
  return import.meta.env?.[name] ?? globalThis.process?.env?.[name] ?? undefined;
}

/** Operator-run Kubo API with write access. Public gateways are read-only and cannot store a vault. */
export const IPFS_API_URL = readSetting('PUBLIC_IPFS_API_URL') || undefined;

/** Read-only gateway for fetching vault packets. */
export const IPFS_GATEWAY_URL = readSetting('PUBLIC_IPFS_GATEWAY_URL') || 'https://ipfs.io';

/** Comma-separated wss:// relay URLs. Public defaults are not verified live. */
export const NOSTR_RELAYS = readSetting('PUBLIC_NOSTR_RELAYS')
  ? readSetting('PUBLIC_NOSTR_RELAYS').split(',').map((url) => url.trim()).filter(Boolean)
  : DEFAULT_NOSTR_RELAYS;
