import { html, nothing } from "lit";
import { createElement, CircleHelp } from "lucide";
import { describeStorage, R2_DEFAULT_REGION, STORAGE_CHOICES } from "../../lib/storage-settings.js";
import { MIN_PASSPHRASE_LENGTH } from "../../lib/vault-storage-service.js";

const icon = (node) => createElement(node, { class: "icon", "aria-hidden": "true" });

/** CORS policy for Cloudflare R2, listing the origin this page is served from. */
function corsPolicyJson() {
  const origins = [globalThis.location?.origin].filter((origin) => origin && origin !== "null");
  return JSON.stringify([{ AllowedOrigins: origins, AllowedMethods: ["GET", "PUT", "HEAD"], AllowedHeaders: ["*"] }], null, 2);
}

const R2_FIELD_MAP = [
  { field: "S3 endpoint", where: "On the token page, under \"Use jurisdiction-specific endpoints for S3 clients\", the Default URL.", example: "https://<account-id>.r2.cloudflarestorage.com" },
  { field: "Region", where: "Not shown in Cloudflare. Keep the default.", example: "auto" },
  { field: "Bucket name", where: "The bucket name you chose when you created it.", example: "closeby" },
  { field: "Access key ID", where: "On the token page, under \"Use the following credentials for S3 clients\".", example: "Shown on the token page" },
  { field: "Secret access key", where: "On the token page, under \"Use the following credentials for S3 clients\". Shown once.", example: "Shown on the token page" },
];

function openR2Guide(event) {
  event.currentTarget.closest(".storage-settings")?.querySelector("dialog.r2-guide")?.showModal();
}

function copyCorsPolicy(event) {
  navigator.clipboard?.writeText(corsPolicyJson());
  event.currentTarget.textContent = "Copied";
}

/** Full R2 setup guide in a popup dialog. */
function r2GuideDialog() {
  return html`
    <dialog class="r2-guide" aria-labelledby="r2-guide-heading">
      <form method="dialog" class="r2-guide-close"><button class="button button-plain" aria-label="Close guide">Close</button></form>
      <h3 id="r2-guide-heading">Cloudflare R2 setup</h3>
      <p class="small">R2 is free to start. The steps below take about ten minutes. Cloudflare's menu labels can change; the names in quotes are what the dashboard shows at the time of writing.</p>

      <h4>1. Create a bucket</h4>
      <ol class="small">
        <li>You need a Cloudflare account. If you do not have one, <a href="https://dash.cloudflare.com/sign-up" target="_blank" rel="noopener">create a free account</a>. Otherwise, <a href="https://dash.cloudflare.com/" target="_blank" rel="noopener">sign in to the dashboard</a>.</li>
        <li>In the left menu, choose Storage &amp; Database, then R2 Object Storage.</li>
        <li>Choose Create bucket. Name it, for example <code>closeby-vaults</code>. Use lowercase letters, digits, and hyphens.</li>
        <li>Leave public access off. The bucket holds only encrypted vaults.</li>
      </ol>

      <h4>2. Create an API token</h4>
      <ol class="small">
        <li>On the R2 Object Storage page, find the Account Details card and choose <strong>Manage API Tokens</strong>.</li>
        <li>Choose <strong>Create Account API Token</strong>.</li>
        <li>Token name: enter something like <code>closeby-app</code>.</li>
        <li>Permissions: choose <strong>Object Read &amp; Write</strong>. Do not choose an Admin option; the app only reads and writes vault files.</li>
        <li>Bucket scope: choose <strong>Apply to specific buckets only</strong> and select the bucket you created.</li>
        <li>TTL: keep <strong>Forever</strong>, or choose a date and create a new token before it expires.</li>
        <li>Client IP Address Filtering: leave both Include and Exclude empty. Phones and laptops change networks, so an IP filter would block saves.</li>
        <li>Create the token. This page shows the Access Key ID and Secret Access Key under "Use the following credentials for S3 clients". Copy all three values now; Cloudflare does not show the secret again.</li>
      </ol>

      <h4>3. Enter the values in Closeby</h4>
      <table class="small r2-field-map">
        <thead><tr><th scope="col">Closeby field</th><th scope="col">Where to find it in Cloudflare</th><th scope="col">Example</th></tr></thead>
        <tbody>${R2_FIELD_MAP.map((row) => html`<tr><th scope="row">${row.field}</th><td>${row.where}</td><td><code>${row.example}</code></td></tr>`)}</tbody>
      </table>
      <ol class="small">
        <li>Choose Cloudflare R2 above, fill in the five fields, and choose Save storage settings.</li>
      </ol>

      <h4>4. Allow this app's origin (CORS)</h4>
      <ol class="small">
        <li>In the bucket, go to Settings, open the CORS Policy section, and choose Add or edit policy. Paste the JSON below.</li>
        <li>The JSON lists the address you are on now. To open Closeby from another address, add it to AllowedOrigins. An origin is the scheme, host, and port only: no path and no trailing slash.</li>
        <li>Use <code>"*"</code> for AllowedHeaders. Cloudflare's suggestion list is a helper, and this value works with the app.</li>
        <li>Save the policy, then create or unlock your vault in Closeby and save. The "Last save" line should say it succeeded.</li>
      </ol>
      <button class="button button-plain small" type="button" @click=${copyCorsPolicy}>Copy CORS JSON</button>
      <pre class="small"><code>${corsPolicyJson()}</code></pre>
      <p class="muted small">If saving fails with a CORS or access error, check that the origin in the address bar matches the CORS policy exactly, then check the token's bucket and permission.</p>
    </dialog>`;
}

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
            <label class="backend-choice">
              <span>${choice.label}${choice.recommended ? html` <span class="muted small">Recommended, free tier</span>` : nothing}</span>
              <input type="radio" name="backend" value=${choice.id} ?checked=${settings.backend === choice.id} />
            </label>`)}
        </fieldset>
        <fieldset class="r2-settings">
          <legend>Cloudflare R2 settings</legend>
          <button class="icon-button r2-help" type="button" @click=${openR2Guide} aria-label="Open the Cloudflare R2 setup guide" title="Cloudflare R2 setup guide">${icon(CircleHelp)}</button>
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
        <button class="button button-outline" type="submit" ?disabled=${app.busy}>Save storage settings</button>
      </form>
      ${r2GuideDialog()}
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
