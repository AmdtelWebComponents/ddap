// Device-only display name for an address. CIP-30 exposes no account name, and this label is never published.
const PREFIX = 'closeby-account-label:';
export const ACCOUNT_LABEL_MAX_LENGTH = 40;

export function readAccountLabel(address, storage = globalThis.localStorage) {
  if (!address || !storage) return '';
  return storage.getItem(PREFIX + address) ?? '';
}

export function writeAccountLabel(address, label, storage = globalThis.localStorage) {
  if (!address || !storage) return '';
  const trimmed = String(label ?? '').trim().slice(0, ACCOUNT_LABEL_MAX_LENGTH);
  if (trimmed) storage.setItem(PREFIX + address, trimmed);
  else storage.removeItem(PREFIX + address);
  return trimmed;
}
