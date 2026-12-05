import { html, nothing } from "lit";
import { createElement, Download, KeyRound, LockKeyhole, Upload } from "lucide";

const icon = (node) => createElement(node, { class: "icon", "aria-hidden": "true" });

export function renderVaultPanel(app) {
  if (app.vaultStatus === 'none') return nothing;
  return html`
    <section class="vault-panel" aria-labelledby="vault-heading">
      <h3 id="vault-heading">${icon(LockKeyhole)} Local vault</h3>
      <p class="muted small">Each wallet address has its own vault. Connecting a different wallet creates a separate vault and does not merge profiles.</p>
      ${app.verification ? html`<p class="muted small">${app.verification}</p>` : nothing}
      ${app.vaultStatus === 'create' ? createForm(app) : nothing}
      ${app.vaultStatus === 'locked' ? unlockForm(app) : nothing}
      ${app.vaultStatus === 'unlocked' ? html`<p class="muted small" role="status">Vault unlocked for this session. It locks again when you reload or disconnect.</p>` : nothing}
      ${app.vaultStatus === 'unlocked' ? html`<button class="button button-plain" @click=${app.lockVault}>Lock vault</button>` : nothing}
      ${app.vaultStatus !== 'create' ? exportSection(app) : nothing}
      ${app.vaultStatus !== 'unlocked' ? restoreForm(app) : nothing}
      ${app.notice ? html`<p class="copy-status" role="status">${app.notice}</p>` : nothing}
      ${app.error ? html`<p class="error" role="alert">${app.error}</p>` : nothing}
    </section>`;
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

function exportSection(app) {
  return html`
    <div class="vault-export">
      <p class="muted small">Export saves an encrypted <strong>.enc</strong> file. To restore it, connect the same wallet, choose Restore from a vault file, and enter the passphrase. The file cannot be opened without the passphrase.</p>
      <button class="button button-outline" @click=${app.exportVault} ?disabled=${app.busy}>${icon(Download)} Export vault file</button>
    </div>`;
}

function restoreForm(app) {
  return html`
    <details class="vault-restore">
      <summary>Restore from a vault file</summary>
      <form class="vault-form" @submit=${app.importVault}>
        <p class="muted small">Restoring replaces any vault saved in this browser for this wallet.</p>
        <label for="vault-restore-file">Vault file (.enc)</label>
        <input id="vault-restore-file" name="file" type="file" accept=".enc,application/json" required />
        <label for="vault-restore-passphrase">Passphrase</label>
        <input id="vault-restore-passphrase" name="passphrase" type="password" autocomplete="current-password" required />
        <button class="button button-outline" type="submit" ?disabled=${app.busy}>${icon(Upload)} Restore vault</button>
      </form>
    </details>`;
}
