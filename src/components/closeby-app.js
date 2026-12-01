import { renderNavItem, renderRender } from "./views/shell.js";
import { renderHome } from "./views/home.js";
import { renderProfileView } from "./views/profile.js";
import { renderWalletFallback, renderWalletView } from "./views/wallet.js";
import { LitElement } from 'lit';
import { emptyProfile, profileFromForm } from '../lib/profile.js';
import { findCardanoWallets } from '../lib/wallet.js';


class ClosebyApp extends LitElement {
  static properties = {
    view: { state: true }, profile: { state: true }, saved: { state: true },
    wallets: { state: true }, connectedWallet: { state: true }, network: { state: true },
    busy: { state: true }, error: { state: true }, menuOpen: { state: true }, copyMessage: { state: true },
  };

  constructor() {
    super();
    this.view = 'home';
    this.profile = emptyProfile();
    this.saved = false;
    this.wallets = [];
    this.connectedWallet = '';
    this.network = null;
    this.busy = false;
    this.error = '';
    this.menuOpen = false;
    this.copyMessage = '';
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
    this.busy = true;
    this.error = '';
    try {
      const api = await wallet.provider.enable();
      const network = await api.getNetworkId();
      this.connectedWallet = wallet.name;
      this.network = network;
      this.navigate(this.saved ? 'home' : 'profile');
    } catch {
      this.error = 'Could not connect. Check your wallet permissions and try again.';
    } finally {
      this.busy = false;
    }
  }

  disconnect() {
    this.connectedWallet = '';
    this.network = null;
    this.navigate('home');
  }

  saveProfile(event) {
    event.preventDefault();
    const form = event.currentTarget;
    if (!form.reportValidity()) return;
    const profile = profileFromForm(form);
    if (!profile.name) {
      this.error = 'Please enter a display name.';
      return;
    }
    this.profile = profile;
    this.saved = true;
    this.navigate('home');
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