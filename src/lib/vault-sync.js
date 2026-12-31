export const WRITE_ANYWAY_PHRASE = 'WRITE ANYWAY';
export const WRITE_ANYWAY_WARNING = 'Network is unreachable. This will overwrite any newer vault that may exist on other devices. The next successful sync will treat this version as the latest.';

/**
 * @param {{ syncState: string, pendingWrite: boolean, storageBackend?: string }} state
 * syncState: none | checking | synced | local-only | unreadable
 * A local-only backend never reaches the network, so only an unpublished change blocks saving.
 */
export function canWrite({ syncState, pendingWrite, storageBackend }) {
  if (storageBackend === 'local-only') return !pendingWrite;
  return !pendingWrite && (syncState === 'synced' || syncState === 'none');
}

/** @param {{ syncState: string, pendingWrite: boolean, storageBackend?: string }} state */
export function writeBlockedReason({ syncState, pendingWrite, storageBackend }) {
  if (canWrite({ syncState, pendingWrite, storageBackend })) return '';
  if (syncState === 'checking') return 'Checking the network before saving.';
  if (syncState === 'unreadable') return 'The network copy cannot be opened with this passphrase. Saving is locked.';
  if (pendingWrite) return 'An unpublished change is waiting to sync. Saving is locked until it publishes.';
  return 'Network is unreachable. Retry sync before saving.';
}

/** Write anyway is offered only when the network is unreachable and this device has a copy. */
export function canWriteAnyway({ syncState, hasLocalCopy, storageBackend }) {
  return storageBackend !== 'local-only' && syncState === 'local-only' && Boolean(hasLocalCopy);
}
