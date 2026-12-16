import { html, nothing } from "lit";
import { createElement, KeyRound, LockKeyhole } from "lucide";
import { bech32FromAddress } from "../../lib/cardano-auth.js";
import { canWriteAnyway, writeBlockedReason, WRITE_ANYWAY_PHRASE, WRITE_ANYWAY_WARNING } from "../../lib/vault-sync.js";
import { renderAddress } from "./address.js";
import { PIN_PRESETS } from "../../lib/pin-settings.js";
import { publicGatewayNote } from "../../lib/connect-steps.js";
import { renderBackupSection, renderStoragePanel } from "./storage.js";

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
      ${canWriteAnyway({ syncState: app.syncState, hasLocalCopy: true, storageBackend: app.storageBackend }) ? writeAnywayForm(app) : nothing}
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

function gatewayNote(app) {
  const note = app.vaultStatus === 'unlocked' ? publicGatewayNote(app.stepDetails?.blob) : '';
  return note ? html`<p class="muted small" role="status">${note}</p>` : nothing;
}

export function renderVaultPanel(app) {
  if (app.vaultStatus === 'none') return nothing;
  return html`
    <section class="vault-panel" aria-labelledby="vault-heading">
      <h3 id="vault-heading">${icon(LockKeyhole)} Your vault</h3>
      ${app.identity ? html`<div class="vault-address"><p class="small"><strong>${app.accountLabel || 'Unnamed account'}</strong> <span class="muted">${app.connectedWallet || 'Wallet'}</span></p>${renderAddress(app, bech32FromAddress(app.identity), 'Vault address')}${accountLabelForm(app)}${app.copyMessage ? html`<p class="copy-status" role="status">${app.copyMessage}</p>` : nothing}</div>` : nothing}
      <p class="muted small">Your profile is encrypted with your passphrase, saved to the storage backend you choose (Cloudflare R2 by default), and pointed to by a signed Nostr event. Each wallet address has its own vault and does not merge profiles with other wallets.</p>
      ${app.verification ? html`<p class="muted small">${app.verification}</p>` : nothing}
      ${app.vaultTrust ? html`<p class="muted small" role="status">${app.vaultTrust.text}</p>` : nothing}
      ${gatewayNote(app)}
      ${app.vaultStatus === 'create' ? createForm(app) : nothing}
      ${app.vaultStatus === 'locked' ? unlockForm(app) : nothing}
      ${app.vaultStatus === 'unlocked' ? html`<p class="muted small" role="status">Vault unlocked for this session. It locks again when you reload or disconnect.</p>` : nothing}
      ${app.vaultStatus === 'unlocked' ? html`<button class="button button-plain" @click=${app.lockVault}>Lock vault</button>` : nothing}
      ${app.vaultStatus === 'unlocked' ? syncSection(app) : nothing}
      ${app.notice ? html`<p class="copy-status" role="status">${app.notice}</p>` : nothing}
      ${app.error ? html`<p class="error" role="alert">${app.error}</p>` : nothing}
      ${renderStoragePanel(app)}
      ${renderBackupSection(app)}
      ${pinSection(app)}
      ${app.vaultStatus === 'locked' || app.vaultStatus === 'unlocked' ? deleteSection(app) : nothing}
    </section>`;
}

function pinSection(app) {
  return html`
    <details class="pin-settings">
      <summary>Remote pinning (optional)</summary>
      <p class="muted small">Pinning keeps your encrypted vault on a service so other devices can load it. Each enabled service is tried on every save. The token stays in this browser and is never stored in your vault. Use a pin-only, revocable token.</p>
      ${pinServiceList(app)}
      ${pinReport(app)}
      <form class="vault-form" @submit=${app.addPinService}>
        <p class="small"><strong>Add a service</strong></p>
        <div class="pin-presets">${PIN_PRESETS.map((preset) => html`<button class="button button-plain" type="button" @click=${(event) => fillPreset(event, preset)}>Use ${preset.name}</button>`)}</div>
        <p class="muted small">Pinata: JWT from an API key. Filebase: access token for one bucket. Copy the service root from your provider; the app adds <code>/pins</code>.</p>
        <label for="pin-name">Name</label>
        <input id="pin-name" name="name" maxlength="40" autocomplete="off" />
        <label for="pin-endpoint">Endpoint <span>https only</span></label>
        <input id="pin-endpoint" name="endpoint" type="url" autocomplete="off" required placeholder="https://" />
        <label for="pin-token">Access token</label>
        <input id="pin-token" name="token" type="password" autocomplete="off" required />
        <button class="button button-outline" type="submit" ?disabled=${app.busy}>Add service</button>
      </form>
    </details>`;
}

function fillPreset(event, preset) {
  const form = event.currentTarget.closest('form');
  form.querySelector('[name=name]').value = preset.name;
  form.querySelector('[name=endpoint]').value = preset.endpoint;
  form.querySelector('[name=token]').focus();
}

function pinServiceList(app) {
  if (app.pinServices.length === 0) {
    return html`<p class="muted small">No pinning services. Only the IPFS node you upload to keeps the vault available for other devices.</p>`;
  }
  return html`
    <ul class="pin-service-list">
      ${app.pinServices.map((service) => html`
        <li>
          <strong>${service.name}</strong> <span class="muted small">${new URL(service.endpoint).host}</span>${service.enabled ? nothing : html` <span class="muted small">(disabled)</span>`}
          <button class="button button-plain" type="button" ?disabled=${app.busy} @click=${() => app.togglePinService(service.id)}>${service.enabled ? 'Disable' : 'Enable'}</button>
          <button class="button button-plain" type="button" ?disabled=${app.busy} @click=${() => app.removePinService(service.id)}>Remove</button>
        </li>`)}
    </ul>`;
}

/** Per-service result of the last save, with HTTP status, a truncated body, and a hint. */
function pinReport(app) {
  if (!app.pinReport?.length) return nothing;
  return html`
    <ul class="pin-report" role="status">
      ${app.pinReport.map((result) => html`
        <li>
          <strong>${result.name}</strong>: ${PIN_STATE_LABELS[result.state] ?? result.state}${result.httpStatus ? html` (HTTP ${result.httpStatus})` : nothing}${result.message ? html`. ${result.message}` : nothing}
          ${result.hint ? html`<br /><span class="muted small">${result.hint}</span>` : nothing}
          ${result.body ? html`<br /><code class="small">${result.body}</code>` : nothing}
        </li>`)}
    </ul>`;
}

const PIN_STATE_LABELS = { pinned: 'pinned', queued: 'pin requested', failed: 'failed', removed: 'unpinned' };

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
