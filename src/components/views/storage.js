import { html, nothing } from "lit";
import { describeStorage, R2_DEFAULT_REGION, STORAGE_CHOICES } from "../../lib/storage-settings.js";
import { MIN_PASSPHRASE_LENGTH } from "../../lib/vault-storage-service.js";

const R2_SETUP_STEPS = [
  "Create a Cloudflare account, open R2 Object Storage, and enable it. The free tier covers a profile-sized vault.",
  "Create a private bucket. Do not enable public access; the vault is already encrypted, but private is still the right default.",
  "Create an API token with Object Read and Write, limited to that bucket. Copy the Access Key ID and Secret Access Key; the secret is shown once.",
  "Copy the S3 API endpoint for the account: https://<account-id>.r2.cloudflarestorage.com. Leave the region as auto.",
  "In the bucket CORS settings, allow GET, PUT, and HEAD from this app's origin, with the headers authorization, content-type, x-amz-content-sha256, and x-amz-date.",
];

/** Storage backend choice, R2 fields, setup steps, and the last save result. */
export function renderStoragePanel(app) {
  const settings = app.storageSettings;
  const status = describeStorage(settings);
  const r2 = settings.r2;
  return html`
    <details class="storage-settings">
      <summary>Storage backend</summary>
      <p class="small" role="status"><strong>Active:</strong> ${status.label}${status.backend === "r2" ? " (recommended)" : nothing}${status.reason ? html`. <span class="error">${status.reason}</span>` : nothing}</p>
      ${app.lastWrite ? html`<p class="small" role="status"><strong>Last save ${app.lastWrite.ok ? "succeeded" : "failed"}:</strong> ${app.lastWrite.message}</p>` : nothing}
      <p class="muted small">Only ciphertext leaves this device. Storage settings, including R2 keys, stay in this browser's local storage and are never sent to the app or a server.</p>
      <form class="vault-form" @submit=${app.saveStorageSettings}>
        <fieldset>
          <legend>Backend</legend>
          ${STORAGE_CHOICES.map((choice) => html`
            <label class="radio">
              <input type="radio" name="backend" value=${choice.id} ?checked=${settings.backend === choice.id} />
              ${choice.label}${choice.recommended ? html` <span class="muted small">Recommended, free tier</span>` : nothing}
            </label>`)}
        </fieldset>
        <fieldset>
          <legend>Cloudflare R2 settings</legend>
          <label for="storage-r2-endpoint">S3 endpoint</label>
          <input id="storage-r2-endpoint" name="endpoint" type="url" autocomplete="off" spellcheck="false" placeholder="https://<account-id>.r2.cloudflarestorage.com" .value=${r2.endpoint} />
          <label for="storage-r2-region">Region</label>
          <input id="storage-r2-region" name="region" autocomplete="off" spellcheck="false" .value=${r2.region || R2_DEFAULT_REGION} />
          <label for="storage-r2-bucket">Bucket name</label>
          <input id="storage-r2-bucket" name="bucket" autocomplete="off" spellcheck="false" .value=${r2.bucket} />
          <label for="storage-r2-key-id">Access key ID</label>
          <input id="storage-r2-key-id" name="accessKeyId" autocomplete="off" spellcheck="false" .value=${r2.accessKeyId} />
          <label for="storage-r2-secret">Secret access key</label>
          <input id="storage-r2-secret" name="secretAccessKey" type="password" autocomplete="off" placeholder=${r2.secretAccessKey ? "Saved on this device. Leave blank to keep it." : ""} />
        </fieldset>
        <details class="setup">
          <summary>Cloudflare R2 setup (free tier)</summary>
          <ol class="small">${R2_SETUP_STEPS.map((step) => html`<li>${step}</li>`)}</ol>
        </details>
        <button class="button button-outline" type="submit" ?disabled=${app.busy}>Save storage settings</button>
      </form>
    </details>`;
}

/** Local export is always available once a device copy exists; import is offered when this device has none. */
export function renderBackupSection(app) {
  const canExport = app.vaultStatus === "locked" || app.vaultStatus === "unlocked";
  const canImport = app.vaultStatus === "create" || app.vaultStatus === "locked";
  if (!canExport && !canImport) return nothing;
  return html`
    <details class="backup-settings">
      <summary>Local backup (export and import)</summary>
      <p class="muted small">A backup holds only the encrypted vault and needs your passphrase to open. It works without any remote backend. A lost passphrase makes the vault unrecoverable, so keep the file and the passphrase safe.</p>
      ${canExport ? html`<button class="button button-outline" type="button" ?disabled=${app.busy} @click=${app.exportVault}>Export encrypted backup</button>` : nothing}
      ${canImport ? html`
        <form class="vault-form" @submit=${app.importVault}>
          <label for="backup-file">Backup file</label>
          <input id="backup-file" name="file" type="file" accept="application/json,.json" required />
          <label for="backup-passphrase">Vault passphrase</label>
          <input id="backup-passphrase" name="passphrase" type="password" autocomplete="current-password" minlength=${MIN_PASSPHRASE_LENGTH} required />
          <button class="button button-outline" type="submit" ?disabled=${app.busy}>Import backup</button>
        </form>` : nothing}
    </details>`;
}
