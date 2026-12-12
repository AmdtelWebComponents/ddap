/**
 * Maps a VaultStorageService read result to the trust line shown in the vault panel.
 * @param {{ trusted: boolean, notice?: string }} result
 * @returns {{ trusted: boolean, text: string }}
 */
export function describeVaultTrust({ trusted, notice = '' }) {
  if (trusted) return { trusted, text: 'Confirmed by Nostr and IPFS.' };
  return { trusted, text: ['Local copy only; the network did not confirm it.', notice].filter(Boolean).join(' ') };
}
