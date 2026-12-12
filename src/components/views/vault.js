import { html, nothing } from "lit";
import { createElement, KeyRound, LockKeyhole } from "lucide";
import { bech32FromAddress } from "../../lib/cardano-auth.js";
import { canWriteAnyway, writeBlockedReason, WRITE_ANYWAY_PHRASE, WRITE_ANYWAY_WARNING } from "../../lib/vault-sync.js";
import { renderAddress } from "./address.js";

const SYNC_LABELS = {
  none: 'No network copy yet',
  checking: 'Checking the network...',
  synced: 'Synced',
  'local-only': 'Local copy only',
  unreadable: 'Network copy unreadable',
};

function syncSection(app) {
  const blocked = writeBlockedReason(app);
  const showRetry = app.syncState === 'local-only' || app.syncState === 'unreadable';
  return html`
    <div class="sync-status">
      <p class="small" role="status"><strong>Sync:</strong> ${SYNC_LABELS[app.syncState] ?? app.syncState}${app.pendingWrite ? ' (unpublished change)' : ''}</p>
      ${blocked ? html`<p class="muted small">${blocked}</p>` : nothing}
      ${showRetry ? html`<button class="button button-plain" type="button" ?disabled=${app.busy} @click=${app.retrySync}>Retry sync</button>` : nothing}
      ${app.pendingWrite ? html`<button class="button button-plain" type="button" ?disabled=${app.busy} @click=${app.publishPendingChange}>Publish pending change</button>` : nothing}
      ${canWriteAnyway({ syncState: app.syncState, hasLocalCopy: true }) ? writeAnywayForm(app) : nothing}
    </div>`;
}

function writeAnywayForm(app) {
  return html`
    <details class="danger-zone">
      <summary>Write anyway</summary>
      <form class="vault-form" @submit=${app.confirmWriteAnyway}>
        <p><strong>${WRITE_ANYWAY_WARNING}</strong></p>
        <label for="vault-write-anyway-confirm">Type ${WRITE_ANYWAY_PHRASE} to confirm</label>
        <input id="vault-write-anyway-confirm" name="confirm" autocomplete="off" required pattern="${WRITE_ANYWAY_PHRASE}" />
        <button class="button button-plain" type="submit" ?disabled=${app.busy}>Write anyway</button>
      </form>
    </details>`;
}

const icon = (node) => createElement(node, { class: "icon", "aria-hidden": "true" });

export function renderVaultPanel(app) {
  if (app.vaultStatus === 'none') return nothing;
  return html`
    <section class="vault-panel" aria-labelledby="vault-heading">
      <h3 id="vault-heading">${icon(LockKeyhole)} Your vault</h3>
      ${app.identity ? html`<div class="vault-address"><p class="small"><strong>${app.accountLabel || 'Unnamed account'}</strong> <span class="muted">${app.connectedWallet || 'Wallet'}</span></p>${renderAddress(app, bech32FromAddress(app.identity), 'Vault address')}${accountLabelForm(app)}${app.copyMessage ? html`<p class="copy-status" role="status">${app.copyMessage}</p>` : nothing}</div>` : nothing}
      <p class="muted small">Your profile is encrypted with your passphrase, stored on IPFS, and pointed to by a signed Nostr event. Each wallet address has its own vault and does not merge profiles with other wallets.</p>
      ${app.verification ? html`<p class="muted small">${app.verification}</p>` : nothing}
      ${app.vaultTrust ? html`<p class="muted small" role="status">${app.vaultTrust.text}</p>` : nothing}
      ${app.vaultStatus === 'create' ? createForm(app) : nothing}
      ${app.vaultStatus === 'locked' ? unlockForm(app) : nothing}
      ${app.vaultStatus === 'unlocked' ? html`<p class="muted small" role="status">Vault unlocked for this session. It locks again when you reload or disconnect.</p>` : nothing}
      ${app.vaultStatus === 'unlocked' ? html`<button class="button button-plain" @click=${app.lockVault}>Lock vault</button>` : nothing}
      ${app.vaultStatus === 'unlocked' ? syncSection(app) : nothing}
      ${app.notice ? html`<p class="copy-status" role="status">${app.notice}</p>` : nothing}
      ${app.error ? html`<p class="error" role="alert">${app.error}</p>` : nothing}
      ${pinSection(app)}
      ${app.vaultStatus === 'locked' || app.vaultStatus === 'unlocked' ? deleteSection(app) : nothing}
    </section>`;
}

function pinSection(app) {
  return html`
    <details class="pin-settings">
      <summary>Remote pinning (optional)</summary>
      <p class="muted small">${app.pinHost ? html`Pinning to <strong>${app.pinHost}</strong>.` : 'Not set. Without a pinning service, only the IPFS node you upload to keeps the vault available for other devices.'}</p>
      <p class="muted small">Pinning keeps your encrypted vault on a service so other devices can load it. Free tiers: <a href="https://pinata.cloud" rel="noopener">Pinata</a> and <a href="https://filebase.com" rel="noopener">Filebase</a>. Copy the IPFS Pinning Service API endpoint and a pin-only access token from your provider. The token stays in this browser and is never stored in your vault.</p>
      <form class="vault-form" @submit=${app.savePinSettings}>
        <label for="pin-endpoint">Pinning endpoint <span>https only</span></label>
        <input id="pin-endpoint" name="endpoint" type="url" autocomplete="off" required placeholder="https://" />
        <label for="pin-token">Access token</label>
        <input id="pin-token" name="token" type="password" autocomplete="off" required />
        <button class="button button-outline" type="submit" ?disabled=${app.busy}>Save pinning</button>
      </form>
      ${app.pinHost ? html`<button class="button button-plain" type="button" ?disabled=${app.busy} @click=${app.clearPinSettings}>Remove pinning</button>` : nothing}
    </details>`;
}

function accountLabelForm(app) {
  return html`
    <form class="vault-form account-label-form" @submit=${app.saveAccountLabel}>
      <label for="vault-account-label">Account name <span>Stored on this device only</span></label>
      <input id="vault-account-label" name="label" maxlength="40" autocomplete="off" placeholder="e.g. Main account" .value=${app.accountLabel} />
      <button class="button button-outline" type="submit">Save name</button>
    </form>`;
}

function createForm(app) {
  return html`
    <form class="vault-form" @submit=${app.createVault}>
      <p>Your profile will be encrypted with a passphrase only you know. A forgotten passphrase cannot be recovered, and a lost passphrase makes the vault unreadable.</p>
      <label for="vault-create-passphrase">New passphrase <span>At least 12 characters</span></label>
      <input id="vault-create-passphrase" name="passphrase" type="password" autocomplete="new-password" minlength="12" required />
      <label for="vault-create-confirm">Confirm passphrase</label>
      <input id="vault-create-confirm" name="confirm" type="password" autocomplete="new-password" minlength="12" required />
      <button class="button button-primary" type="submit" ?disabled=${app.busy}>${icon(KeyRound)} Create vault</button>
    </form>`;
}

function unlockForm(app) {
  return html`
    <form class="vault-form" @submit=${app.unlockVault}>
      <label for="vault-unlock-passphrase">Vault passphrase</label>
      <input id="vault-unlock-passphrase" name="passphrase" type="password" autocomplete="current-password" required />
      <button class="button button-primary" type="submit" ?disabled=${app.busy}>${icon(KeyRound)} Unlock vault</button>
    </form>`;
}

function deleteSection(app) {
  return html`
    <details class="danger-zone">
      <summary>Delete vault</summary>
      <form class="vault-form" @submit=${app.deleteVault}>
        <p><strong>This cannot be undone.</strong> The Nostr pointer for this address is replaced with a deletion marker and this browser's copy is cleared. Encrypted data may still exist on IPFS if another node pinned it. Deleting does not need your passphrase.</p>
        <label for="vault-delete-confirm">Type DELETE to confirm</label>
        <input id="vault-delete-confirm" name="confirm" autocomplete="off" required pattern="DELETE" />
        <button class="button button-plain" type="submit" ?disabled=${app.busy}>Delete vault</button>
      </form>
    </details>`;
}
