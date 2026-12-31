import { renderNavItem, renderRender } from "./views/shell.js";
import { renderHome } from "./views/home.js";
import { renderProfileView } from "./views/profile.js";
import { renderWalletFallback, renderWalletView } from "./views/wallet.js";
import { LitElement } from 'lit';
import { avatarSizeWarning, emptyProfile, normalizeProfile, profileFromForm } from '../lib/profile.js';
import { findCardanoWallets } from '../lib/wallet.js';
import { bech32FromAddress, challengePayloadHex, createChallenge, verifyChallengeSignature } from '../lib/cardano-auth.js';
import { createIpfsStore } from '../lib/ipfs-transport.js';
import { createNostrPointerStore } from '../lib/nostr-pointer.js';
import { createRemotePinner, describePinSummary } from '../lib/pinning-service.js';
import { addPinService, readPinServices, removePinService, setPinServiceEnabled } from '../lib/pin-settings.js';
import { createRemoteUploader } from '../lib/remote-upload.js';
import { CorruptPacketError, VaultDataNotFoundError, VaultNotFoundError, VaultUnavailableError, WrongPassphraseError } from '../lib/vault-errors.js';
import { createIndexedDbVaultCache, createMemoryVaultCache } from '../lib/vault-cache.js';
import { describeVaultTrust } from '../lib/vault-trust.js';
import { canWriteAnyway, writeBlockedReason, WRITE_ANYWAY_PHRASE } from '../lib/vault-sync.js';
import { MIN_PASSPHRASE_LENGTH, VaultStorageService } from '../lib/vault-storage-service.js';
import { emptySteps, failPendingSteps, setStep } from '../lib/connect-steps.js';
import { readAccountLabel, writeAccountLabel } from '../lib/account-label.js';
import { describeStorage, normalizeStorageSettings, readStorageSettings, storageConfigFrom, writeStorageSettings } from '../lib/storage-settings.js';

const VAULT_DATA_SCHEMA = 1;
const MAX_BACKUP_BYTES = 1024 * 1024;

// Shared transports; the per-wallet VaultStorageService is created on connect.
const vaultCache = globalThis.indexedDB ? createIndexedDbVaultCache() : createMemoryVaultCache();
const vaultPointers = createNostrPointerStore();
const vaultIpfs = createIpfsStore();
const vaultPinner = createRemotePinner();
const vaultUploader = createRemoteUploader();

const BACKUP_NOTES = {
  synced: 'Backup copy in sync.',
  mismatch: 'Backup copy has a different CID, so it is not in sync.',
  failed: 'Backup copy failed to upload.',
};

/** Describes where the encrypted packet was stored and the backup state, for the save message. */
function uploadNote(upload) {
  const primary = upload?.source === 'local-node' ? 'Uploaded via local node.' : upload?.source === 'remote' ? `Uploaded via ${upload.via}.` : '';
  return [primary, BACKUP_NOTES[upload?.backup?.state]].filter(Boolean).join(' ');
}

/** Maps a CIP-30 rejection, which is a plain { code, info } object rather than an Error, into a readable Error. */
function walletFailure(step) {
  return (error) => {
    const code = error?.code;
    const info = typeof error?.info === 'string' ? error.info : '';
    console.warn(`Closeby: ${step} failed`, code);
    throw new Error(`${step} failed${code === undefined ? '' : ` (code ${code})`}${info ? `: ${info}` : ''}.`);
  };
}

class ClosebyApp extends LitElement {
  static properties = {
    view: { state: true }, profile: { state: true }, saved: { state: true },
    wallets: { state: true }, connectedWallet: { state: true }, network: { state: true },
    identity: { state: true }, vaultStatus: { state: true }, vaultTrust: { state: true },
    verification: { state: true },
    syncState: { state: true }, pendingWrite: { state: true },
    busy: { state: true }, error: { state: true }, notice: { state: true },
    menuOpen: { state: true }, copyMessage: { state: true }, steps: { state: true }, stepDetails: { state: true },
    accountLabel: { state: true }, avatarWarning: { state: true }, pinServices: { state: true }, pinReport: { state: true },
    storageSettings: { state: true }, lastWrite: { state: true },
  };

  // Held in memory until lock, disconnect, or reload; JavaScript strings cannot be zeroed.
  #passphrase = '';
  #walletApi = null;
  #avatarCheck = 0;
  // Bumped on lock or new sync so stale background results are ignored.
  #syncToken = 0;
  // Records each connect or unlock stage; the checklist view reads these.
  #onStep = (id, status, detail = null) => {
    this.steps = setStep(this.steps, id, status);
    this.stepDetails = { ...this.stepDetails, [id]: detail };
  };

  constructor() {
    super();
    this.view = 'home';
    this.profile = emptyProfile();
    this.saved = false;
    this.wallets = [];
    this.connectedWallet = '';
    this.network = null;
    this.identity = '';
    // none: no wallet connected; locked: connected, vault not open; create: no vault found; unlocked: profile in memory.
    this.vaultStatus = 'none';
    this.vaultTrust = null;
    this.vaultService = null;
    this.verification = '';
    this.busy = false;
    this.error = '';
    this.notice = '';
    this.menuOpen = false;
    this.copyMessage = '';
    // none | checking | synced | local-only | unreadable; pendingWrite means a change awaits publishing.
    this.syncState = 'none';
    this.pendingWrite = false;
    this.steps = emptySteps();
    this.stepDetails = {};
    this.accountLabel = '';
    this.avatarWarning = '';
    this.pinServices = readPinServices();
    this.pinReport = null;
    this.storageSettings = readStorageSettings();
    this.lastWrite = null;
  }

  createRenderRoot() { return this; }

  /** The write lock treats local-only saves differently; see canWrite in vault-sync. */
  get storageBackend() {
    return this.storageSettings.backend;
  }

  navigate(view) {
    this.view = view;
    this.menuOpen = false;
    this.error = '';
    if (view === 'wallet') this.findWallets();
    if (view === 'profile') this.checkAvatar(this.profile.avatarUrl);
    window.scrollTo({ top: 0 });
  }

  findWallets() {
    this.wallets = findCardanoWallets(window.cardano);
  }

  /** Loads an https avatar in the browser to read its size; advisory only, never blocks saving. */
  checkAvatar(url) {
    const check = ++this.#avatarCheck;
    this.avatarWarning = '';
    if (!url.startsWith('https://')) return;
    const image = new Image();
    image.onload = () => {
      if (check === this.#avatarCheck) this.avatarWarning = avatarSizeWarning(image.naturalWidth, image.naturalHeight) ?? '';
    };
    image.onerror = () => {
      if (check === this.#avatarCheck) this.avatarWarning = 'Could not load this image. Check the address.';
    };
    image.src = url;
  }

  async connect(wallet) {
    if (this.busy) return;
    this.steps = emptySteps();
    this.stepDetails = {};
    await this.withBusy(async () => {
      this.#onStep('wallet', 'pending');
      const api = await wallet.provider.enable().catch(walletFailure('Enabling the wallet'));
      const network = await api.getNetworkId().catch(walletFailure('Reading the network'));
      const addresses = await api.getUsedAddresses().catch(walletFailure('Reading wallet addresses'));
      const address = addresses[0] ?? (await api.getChangeAddress().catch(walletFailure('Reading wallet addresses')));
      this.#onStep('wallet', 'success');

      this.#onStep('sign-in', 'pending');
      await this.authenticate(api, address);
      this.#onStep('sign-in', 'success');

      await this.endVaultSession();
      this.#walletApi = api;
      this.vaultService = this.createVaultService(api);
      const vaultStatus = await this.probeVaultStatus(this.vaultService, address);
      this.identity = address;
      this.accountLabel = readAccountLabel(address);
      this.connectedWallet = wallet.name;
      this.network = network;
      this.vaultStatus = vaultStatus;
      this.verification = 'Wallet control proven on this device. Nothing is sent to a server.';
      this.#onStep('ready', 'success');
    }, 'Could not connect. Check your wallet permissions and try again.');
  }

  /** Picks the first vault screen. Unreachable relays fall back to unlock, which reports the network error. */
  async probeVaultStatus(service, address) {
    try {
      if (await service.hasLocalCopy(address)) return 'locked';
      if (await service.hasVault(address, { onStep: this.#onStep })) return 'locked';
      this.notice = 'No vault exists for this wallet yet. Create one with a new passphrase.';
      return 'create';
    } catch (error) {
      if (error instanceof VaultUnavailableError) return 'locked';
      throw error;
    }
  }

  /** Signs a fresh challenge with the wallet and verifies it locally. */
  async authenticate(api, address) {
    const challenge = createChallenge({ domain: window.location.host, address });
    const signed = await api.signData(bech32FromAddress(address), challengePayloadHex(challenge.message)).catch(walletFailure('Signing the sign-in challenge'));
    if (!signed?.signature || !signed?.key) throw new Error('The wallet returned no signature.');
    verifyChallengeSignature({ address, message: challenge.message, expiresAt: challenge.expiresAt, signature: signed });
  }

  /** @param {{ signData: Function }} api CIP-30 API for the connected wallet */
  createVaultService(api) {
    const service = new VaultStorageService({
      signer: { signData: (address, payloadHex) => api.signData(address, payloadHex).catch(walletFailure('Signing the vault key')) },
      pointers: vaultPointers,
      ipfs: vaultIpfs,
      pinner: vaultPinner,
      remoteUploader: vaultUploader,
      cache: vaultCache,
    });
    try {
      service.configureStorage(storageConfigFrom(this.storageSettings));
    } catch {
      // Unusable saved settings: keep the backend choice so a save reports the missing setup.
      service.configureStorage({ backend: this.storageSettings.backend, objectStore: null });
    }
    return service;
  }

  /** Saves storage settings on this device. Secrets stay in this browser and are never sent to a server. */
  saveStorageSettings(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    try {
      const settings = normalizeStorageSettings({
        backend: data.get('backend'),
        r2: {
          endpoint: data.get('endpoint'),
          region: data.get('region'),
          bucket: data.get('bucket'),
          accessKeyId: data.get('accessKeyId'),
          secretAccessKey: data.get('secretAccessKey'),
        },
      }, this.storageSettings);
      writeStorageSettings(settings);
      this.storageSettings = settings;
      this.vaultService?.configureStorage(storageConfigFrom(settings));
      form.querySelector('[name=secretAccessKey]').value = '';
      this.error = '';
      this.notice = `Saved on this device. Saves now go to ${describeStorage(settings).label}.`;
    } catch (error) {
      this.error = error instanceof Error ? error.message : 'Could not save storage settings.';
    }
  }

  /** Adds a pinning service on this device only. The token is never shown again after saving. */
  addPinService(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    try {
      this.pinServices = addPinService({ name: data.get('name'), endpoint: data.get('endpoint'), token: data.get('token') });
      form.reset();
      this.error = '';
      this.notice = 'Pinning service added on this device. It applies to the next publish.';
    } catch (error) {
      this.error = error instanceof Error ? error.message : 'Could not add the pinning service.';
    }
  }

  togglePinService(id) {
    const service = this.pinServices.find((entry) => entry.id === id);
    if (!service) return;
    this.pinServices = setPinServiceEnabled(id, !service.enabled);
  }

  removePinService(id) {
    this.pinServices = removePinService(id);
    this.notice = 'Pinning service removed from this device.';
  }

  saveAccountLabel(event) {
    event.preventDefault();
    const label = new FormData(event.currentTarget).get('label');
    this.accountLabel = writeAccountLabel(this.identity, label);
    this.notice = this.accountLabel ? 'Account name saved on this device.' : 'Account name removed.';
  }

  async disconnect() {
    await this.endVaultSession();
    this.steps = emptySteps();
    this.stepDetails = {};
    this.copyMessage = '';
    this.identity = '';
    this.accountLabel = '';
    this.connectedWallet = '';
    this.network = null;
    this.vaultStatus = 'none';
    this.verification = '';
    this.notice = '';
    this.navigate('home');
  }

  async createVault(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const passphrase = String(data.get('passphrase') || '');
    if (passphrase.length < MIN_PASSPHRASE_LENGTH) {
      this.error = `Use a passphrase of at least ${MIN_PASSPHRASE_LENGTH} characters.`;
      return;
    }
    if (passphrase !== String(data.get('confirm') || '')) {
      this.error = 'The passphrases do not match.';
      return;
    }
    await this.withBusy(async () => {
      await this.persistVault(emptyProfile(), passphrase);
      form.reset();
    }, 'Could not create the vault. Try again.');
  }

  async unlockVault(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const passphrase = String(new FormData(form).get('passphrase') || '');
    this.steps = emptySteps();
    this.stepDetails = {};
    await this.withBusy(async () => {
      // Local-first: a device copy opens immediately and the network is checked in the background.
      const local = await this.vaultService.readLocal(this.identity, passphrase, { onStep: this.#onStep }).catch(() => null);
      if (local) {
        this.openVault({ ...local, trusted: false, notice: "Showing this device's copy. Checking the network..." });
        this.#onStep('ready', 'success');
        this.#passphrase = passphrase;
        this.pendingWrite = Boolean(local.pending);
        form.reset();
        this.#reconcileInBackground(passphrase);
        return;
      }
      try {
        const result = await this.vaultService.resolveAndDecrypt(this.identity, passphrase, { onStep: this.#onStep });
        this.openVault(result);
        this.#onStep('ready', 'success');
        this.syncState = 'synced';
        this.#passphrase = passphrase;
        form.reset();
      } catch (error) {
        if (error instanceof VaultNotFoundError) {
          this.vaultStatus = 'create';
          this.notice = 'No vault exists for this wallet yet. Create one with a new passphrase.';
          return;
        }
        if (error instanceof VaultUnavailableError || error instanceof VaultDataNotFoundError) throw error;
        if (error instanceof WrongPassphraseError || error instanceof CorruptPacketError) throw error;
        throw new Error('Could not open the vault. Check the passphrase and try again.');
      }
    }, 'Could not unlock the vault. Try again.');
  }

  /** Clears the profile, passphrase, and derived keys. The next unlock derives them again. */
  async lockVault() {
    this.#syncToken++;
    this.#passphrase = '';
    this.syncState = 'none';
    this.pendingWrite = false;
    this.profile = emptyProfile();
    this.saved = false;
    this.vaultTrust = null;
    await this.vaultService?.lock();
    if (this.vaultStatus === 'unlocked') this.vaultStatus = 'locked';
  }

  /** Full teardown for disconnect or a new wallet connection. */
  async endVaultSession() {
    await this.lockVault();
    const service = this.vaultService;
    this.vaultService = null;
    await service?.destroy();
  }

  /** Deletes the vault for the current address. Requires typing DELETE; the passphrase is not needed. */
  async deleteVault(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const typed = String(new FormData(form).get('confirm') || '').trim();
    if (typed !== 'DELETE') {
      this.error = 'Type DELETE to confirm.';
      return;
    }
    await this.withBusy(async () => {
      await this.vaultService.deleteVault(this.identity);
      await this.endVaultSession();
      this.vaultService = this.createVaultService(this.#walletApi);
      this.vaultStatus = 'create';
      this.notice = 'Vault deleted for this address. Create a new one with a new passphrase.';
    }, 'Could not delete the vault. Try again.');
  }

  /** Downloads the encrypted device copy. Needs no passphrase and no remote backend. */
  async exportVault() {
    await this.withBusy(async () => {
      const backup = await this.vaultService.exportVault(this.identity);
      const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = 'closeby-vault-backup.json';
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      this.notice = 'Encrypted backup downloaded. You still need the passphrase to open it.';
    }, 'Could not export the vault. Try again.');
  }

  /** Imports an encrypted backup when this device has no copy, then saves it through the configured backend. */
  async importVault(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const file = data.get('file');
    const passphrase = String(data.get('passphrase') || '');
    if (!(file instanceof File) || file.size === 0) {
      this.error = 'Choose a backup file.';
      return;
    }
    if (passphrase.length < MIN_PASSPHRASE_LENGTH) {
      this.error = `Use the vault passphrase (at least ${MIN_PASSPHRASE_LENGTH} characters).`;
      return;
    }
    if (file.size > MAX_BACKUP_BYTES) {
      this.error = 'This file is too large to be a vault backup.';
      return;
    }
    await this.withBusy(async () => {
      if (await this.vaultService.hasLocalCopy(this.identity)) {
        throw new Error('This device already has a vault for this address. Unlock it instead.');
      }
      const { vault } = await this.vaultService.openExport(this.identity, passphrase, await file.text());
      if (vault?.schema !== VAULT_DATA_SCHEMA) throw new Error('Unsupported vault contents.');
      await this.persistVault(normalizeProfile(vault.profile, { requireDisplayName: false }), passphrase);
      form.reset();
      this.notice = 'Backup imported and saved.';
    }, 'Could not import the backup. Try again.');
  }

  async saveProfile(event) {
    event.preventDefault();
    const form = event.currentTarget;
    if (!form.reportValidity()) return;
    if (this.vaultStatus !== 'unlocked') {
      this.error = 'Unlock your vault on My wallet before saving.';
      return;
    }
    const blocked = writeBlockedReason(this);
    if (blocked) {
      this.error = blocked;
      return;
    }
    await this.withBusy(async () => {
      await this.persistVault(normalizeProfile(profileFromForm(form)));
      this.navigate('home');
    }, 'Could not save the profile. Try again.');
  }

  /** Encrypts and publishes the vault through VaultStorageService; the only write path. */
  async persistVault(profile, passphrase = this.#passphrase, { force = false } = {}) {
    const label = describeStorage(this.storageSettings).label;
    try {
      const result = await this.vaultService.encryptAndPublish({ schema: VAULT_DATA_SCHEMA, profile }, this.identity, passphrase, { force });
      if (result.published === false) {
        // Local-only backend: the device copy is the copy. Nothing is pending for the network.
        this.syncState = 'local-only';
        this.pendingWrite = false;
        this.vaultTrust = { trusted: false, text: 'Saved on this device only. Other devices will not see this change.' };
        this.pinReport = null;
        this.lastWrite = { ok: true, message: `Saved on this device only as revision ${result.revision}.` };
      } else {
        this.syncState = 'synced';
        this.pendingWrite = false;
        this.vaultTrust = { trusted: true, text: `Saved as revision ${result.revision}. ${uploadNote(result.upload)} ${describePinSummary(result.pin)}` };
        this.pinReport = result.pin?.services ?? null;
        this.lastWrite = { ok: true, message: `Saved to ${label} as revision ${result.revision}.` };
        console.info(`Closeby vault: published revision ${result.revision} as ${result.cid ?? result.locator} (pin: ${result.pin?.state})`);
      }
    } catch (error) {
      // Only an unreachable network keeps the change on this device. Other failures (wrong passphrase, refused overwrite) surface.
      if (!(error instanceof VaultUnavailableError)) {
        this.lastWrite = { ok: false, message: error instanceof Error ? error.message : 'Save failed.' };
        throw error;
      }
      // The service keeps the change on this device as pending; it publishes after a successful sync.
      this.syncState = 'local-only';
      this.pendingWrite = true;
      this.vaultTrust = { trusted: false, text: 'Saved on this device only. It will publish after a successful sync.' };
      this.lastWrite = { ok: false, message: `Not published to ${label}. Saved on this device; it publishes after a successful sync.` };
    }
    this.#passphrase = passphrase;
    this.profile = profile;
    this.saved = Boolean(profile.displayName);
    this.vaultStatus = 'unlocked';
  }

  /** Re-runs the network check with the held passphrase. */
  async retrySync() {
    if (!this.#passphrase || this.vaultStatus !== 'unlocked') return;
    this.#reconcileInBackground(this.#passphrase);
  }

  /** Publishes a device-only change. The service publishes only when the network copy is confirmed older. */
  async publishPendingChange() {
    if (this.busy || !this.pendingWrite || this.vaultStatus !== 'unlocked' || !this.#passphrase) return;
    await this.withBusy(async () => {
      const result = await this.vaultService.publishPending(this.identity, this.#passphrase, { schema: VAULT_DATA_SCHEMA, profile: this.profile });
      this.#applySync(result);
    }, 'Could not publish the pending change. Try again.');
  }

  /** Publishes the current profile after the user types WRITE ANYWAY. Only offered when the network is unreachable. */
  async confirmWriteAnyway(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const typed = String(new FormData(form).get('confirm') || '').trim();
    if (typed !== WRITE_ANYWAY_PHRASE) {
      this.error = `Type ${WRITE_ANYWAY_PHRASE} to confirm.`;
      return;
    }
    if (!canWriteAnyway({ syncState: this.syncState, hasLocalCopy: this.vaultStatus === 'unlocked', storageBackend: this.storageBackend }) || !this.#passphrase) return;
    await this.withBusy(async () => {
      await this.persistVault(this.profile, this.#passphrase, { force: true });
      form.reset();
    }, 'Could not save. Try again.');
  }

  /** Checks the network without blocking the unlocked view. Never publishes a pending change. */
  async #reconcileInBackground(passphrase) {
    const token = ++this.#syncToken;
    this.syncState = 'checking';
    try {
      const result = await this.vaultService.reconcile(this.identity, passphrase, { onStep: this.#onStep });
      if (token === this.#syncToken) this.#applySync(result);
    } catch (error) {
      if (token !== this.#syncToken) return;
      this.syncState = 'local-only';
      this.notice = error instanceof Error && error.message ? error.message : 'Could not reach the network.';
    }
  }

  /** @param {{ state: string, vault?: unknown, revision?: number, pending?: boolean }} result */
  #applySync(result) {
    this.pendingWrite = Boolean(result.pending);
    switch (result.state) {
      case 'synced':
      case 'remote-newer':
        if (result.vault) {
          this.profile = normalizeProfile(result.vault.profile, { requireDisplayName: false });
          this.saved = Boolean(this.profile.displayName);
        }
        this.syncState = 'synced';
        this.vaultTrust = { trusted: true, text: `Synced to revision ${result.revision}.` };
        return;
      case 'unreadable':
        this.syncState = 'unreadable';
        this.vaultTrust = { trusted: false, text: "The network copy cannot be opened with this passphrase. Showing this device's copy." };
        return;
      case 'local-ahead':
      case 'local-only':
        this.syncState = 'local-only';
        this.vaultTrust = { trusted: false, text: result.pending ? 'Unpublished change on this device. The network is unreachable.' : "Network is unreachable or behind. Showing this device's copy." };
        return;
      default:
        // tombstoned or none: the local copy is already cleared, so return to create.
        this.#passphrase = '';
        this.profile = emptyProfile();
        this.saved = false;
        this.vaultTrust = null;
        this.pendingWrite = false;
        this.syncState = 'none';
        this.vaultStatus = 'create';
        this.notice = 'Your previous vault was deleted. Create a new one with a new passphrase.';
    }
  }

  /** @param {{ vault: unknown, trusted: boolean, notice?: string, source: string }} result */
  openVault({ vault, trusted, notice, source }) {
    if (vault?.schema !== VAULT_DATA_SCHEMA) throw new Error('Unsupported vault contents.');
    this.profile = normalizeProfile(vault.profile, { requireDisplayName: false });
    this.saved = Boolean(this.profile.displayName);
    this.vaultStatus = 'unlocked';
    this.vaultTrust = describeVaultTrust({ trusted, notice });
    console.info(`Closeby vault: loaded from ${source} (trusted: ${trusted})${notice ? `. ${notice}` : ''}`);
  }

  async withBusy(task, fallbackMessage) {
    this.busy = true;
    this.error = '';
    this.notice = '';
    try {
      await task();
    } catch (error) {
      this.error = error instanceof Error && error.message ? error.message : fallbackMessage;
      this.steps = failPendingSteps(this.steps);
    } finally {
      this.busy = false;
    }
  }

  navItem(view, label, node) {
    return renderNavItem(this, view, label, node);
  }

  render() {
    return renderRender(this);
  }

  home() {
    return renderHome(this);
  }

  profileView() {
    return renderProfileView(this);
  }

  /** Copies text and reports the outcome in the page. Callers own the wording of the success message. */
  async copyText(text, successMessage) {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(text);
      this.copyMessage = successMessage;
    } catch {
      this.copyMessage = 'Copy failed. Select the text and copy it manually.';
    }
  }

  walletFallback() {
    return renderWalletFallback(this);
  }

  walletView() {
    return renderWalletView(this);
  }
}

customElements.define('closeby-app', ClosebyApp);
