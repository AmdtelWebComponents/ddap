import { renderNavItem, renderRender } from "./views/shell.js";
import { renderHome } from "./views/home.js";
import { renderProfileView } from "./views/profile.js";
import { renderWalletFallback, renderWalletView } from "./views/wallet.js";
import { LitElement } from 'lit';
import { emptyProfile, normalizeProfile, profileFromForm } from '../lib/profile.js';
import { findCardanoWallets } from '../lib/wallet.js';
import { bech32FromAddress, challengePayloadHex, createChallenge, verifyChallengeSignature } from '../lib/cardano-auth.js';
import { MIN_PASSPHRASE_LENGTH, createVaultSession, openVault, sealVault } from '../lib/vault-crypto.js';
import { createVaultStore } from '../lib/vault-store.js';

const VAULT_DATA_SCHEMA = 1;
const MAX_VAULT_FILE_BYTES = 1_000_000;

const vaultStore = createVaultStore(window.localStorage);

/** Converts a CIP-30 rejection, which is a plain { code, info } object rather than an Error, into a readable Error. */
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
    identity: { state: true }, vaultStatus: { state: true }, verification: { state: true },
    busy: { state: true }, error: { state: true }, notice: { state: true },
    menuOpen: { state: true }, copyMessage: { state: true },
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
    // none: no wallet connected; create: no stored vault; locked: stored vault; unlocked: session key in memory.
    this.vaultStatus = 'none';
    this.verification = '';
    this.busy = false;
    this.error = '';
    this.notice = '';
    this.menuOpen = false;
    this.copyMessage = '';
    // The derived key lives only in memory and is discarded on lock, disconnect, or reload.
    this.vaultSession = null;
  }

  createRenderRoot() { return this; }

  navigate(view) {
    this.view = view;
    this.menuOpen = false;
    this.error = '';
    if (view === 'wallet') this.findWallets();
    window.scrollTo({ top: 0 });
  }

  findWallets() {
    this.wallets = findCardanoWallets(window.cardano);
  }

  async connect(wallet) {
    if (this.busy) return;
    await this.withBusy(async () => {
      const api = await wallet.provider.enable().catch(walletFailure('Enabling the wallet'));
      const network = await api.getNetworkId().catch(walletFailure('Reading the network'));
      const addresses = await api.getUsedAddresses().catch(walletFailure('Reading wallet addresses'));
      const address = addresses[0] ?? (await api.getChangeAddress().catch(walletFailure('Reading wallet addresses')));
      await this.authenticate(api, address);

      this.identity = address;
      this.connectedWallet = wallet.name;
      this.network = network;
      this.lockVault();
      this.vaultStatus = (await vaultStore.load(address)) ? 'locked' : 'create';
      this.verification = 'Wallet control proven on this device. Server verification is pending.';
    }, 'Could not connect. Check your wallet permissions and try again.');
  }

  /** Signs a fresh challenge with the wallet and verifies it locally. */
  async authenticate(api, address) {
    const challenge = createChallenge({ domain: window.location.host, address });
    const signed = await api.signData(bech32FromAddress(address), challengePayloadHex(challenge.message)).catch(walletFailure('Signing the sign-in challenge'));
    if (!signed?.signature || !signed?.key) throw new Error('The wallet returned no signature.');
    verifyChallengeSignature({ address, message: challenge.message, expiresAt: challenge.expiresAt, signature: signed });
    // The stub endpoint records the signed challenge for future server verification; its result does not gate login.
    await fetch('/api/auth/verify', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ address, message: challenge.message, signature: signed.signature, key: signed.key }),
    }).catch(() => undefined);
  }

  disconnect() {
    this.lockVault();
    this.identity = '';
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
      this.vaultSession = await createVaultSession(passphrase);
      await this.persistVault(emptyProfile());
      form.reset();
    }, 'Could not create the vault. Try again.');
  }

  async unlockVault(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const passphrase = String(new FormData(form).get('passphrase') || '');
    await this.withBusy(async () => {
      const stored = await vaultStore.load(this.identity);
      if (!stored) throw new Error('No vault was found for this wallet.');
      const { session, data } = await openVault(JSON.parse(stored), this.identity, passphrase);
      this.openSession(session, data);
      form.reset();
    }, 'Could not unlock the vault. Check the passphrase and try again.');
  }

  lockVault() {
    this.vaultSession = null;
    this.profile = emptyProfile();
    this.saved = false;
    if (this.vaultStatus === 'unlocked') this.vaultStatus = 'locked';
  }

  async importVault(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const file = data.get('file');
    const passphrase = String(data.get('passphrase') || '');
    if (!(file instanceof File) || file.size === 0) {
      this.error = 'Choose a vault file to restore.';
      return;
    }
    if (file.size > MAX_VAULT_FILE_BYTES) {
      this.error = 'That file is too large to be a vault.';
      return;
    }
    await this.withBusy(async () => {
      const text = await file.text();
      let envelope;
      try {
        envelope = JSON.parse(text);
      } catch {
        throw new Error('This file is not a Closeby vault.');
      }
      const { session, data: vaultData } = await openVault(envelope, this.identity, passphrase);
      this.openSession(session, vaultData);
      await vaultStore.save(this.identity, text);
      form.reset();
      this.notice = 'Vault restored. It replaces any vault previously saved in this browser.';
    }, 'Could not restore the vault. Check the file and passphrase.');
  }

  async exportVault() {
    const text = await vaultStore.load(this.identity);
    if (!text) {
      this.error = 'There is no vault to export yet.';
      return;
    }
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'closeby-vault.enc';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
    this.notice = 'Vault exported. Keep the file and your passphrase in separate, safe places.';
  }

  async saveProfile(event) {
    event.preventDefault();
    const form = event.currentTarget;
    if (!form.reportValidity()) return;
    if (this.vaultStatus !== 'unlocked') {
      this.error = 'Unlock your vault on My wallet before saving.';
      return;
    }
    await this.withBusy(async () => {
      await this.persistVault(normalizeProfile(profileFromForm(form)));
      this.navigate('home');
    }, 'Could not save the profile. Try again.');
  }

  /** Encrypts the current vault contents and writes them to local storage. */
  async persistVault(profile) {
    const envelope = await sealVault(this.vaultSession, this.identity, { schema: VAULT_DATA_SCHEMA, profile });
    await vaultStore.save(this.identity, JSON.stringify(envelope));
    this.profile = profile;
    this.saved = Boolean(profile.displayName);
    this.vaultStatus = 'unlocked';
  }

  openSession(session, data) {
    if (data?.schema !== VAULT_DATA_SCHEMA) throw new Error('Unsupported vault contents.');
    this.vaultSession = session;
    this.profile = normalizeProfile(data.profile, { requireDisplayName: false });
    this.saved = Boolean(this.profile.displayName);
    this.vaultStatus = 'unlocked';
  }

  async withBusy(task, fallbackMessage) {
    this.busy = true;
    this.error = '';
    this.notice = '';
    try {
      await task();
    } catch (error) {
      this.error = error instanceof Error && error.message ? error.message : fallbackMessage;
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

  async copyAddress(event) {
    const input = event.currentTarget.parentElement.querySelector('input');
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(input.value);
      this.copyMessage = 'Address copied.';
    } catch {
      input.focus();
      input.select();
      this.copyMessage = 'Select and copy the address above.';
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