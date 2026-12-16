import { html, nothing } from "lit";
import { createElement, ArrowLeft, ArrowRight, Check, ChevronRight, CircleHelp, LockKeyhole, LogOut, RefreshCw, ShieldCheck, Wallet } from "lucide";
import { renderVaultPanel } from "./vault.js";
import { renderConnectSteps } from "./steps.js";
import { hasStepActivity } from "../../lib/connect-steps.js";

const icon = (node) => createElement(node, { class: "icon", "aria-hidden": "true" });

export function renderWalletFallback(app) {
    const address = `${window.location.origin}${window.location.pathname}`;
    return html`
      <div class="wallet-help">
        <div class="wallet-help-heading"><span class="wallet-help-icon">${icon(Wallet)}</span><div><h3>No wallet found</h3><p>A wallet is an app that holds your keys and lets you approve connections. A self-custody wallet gives you control of those keys, but you are responsible for keeping them safe.</p></div></div>
        <p>On Android, Chrome and Brave may not detect a wallet. Try opening this page inside a wallet's built-in dApp browser.</p>
        <div class="wallet-options">
          <a class="wallet-option" href="https://vespr.xyz/download" target="_blank" rel="noopener noreferrer"><span><strong>VESPR</strong><small>Mobile wallet with a dApp browser</small></span>${icon(ArrowRight)}</a>
          <a class="wallet-option" href="https://eternl.io/" target="_blank" rel="noopener noreferrer"><span><strong>Eternl</strong><small>Mobile wallet with a dApp browser</small></span>${icon(ArrowRight)}</a>
        </div>
        <ol class="wallet-steps"><li>Install a wallet from its official site and follow its setup.</li><li>Open its dApp browser and enter this address:</li></ol>
        <div class="address-copy"><label class="visually-hidden" for="wallet-address">Current page address</label><input id="wallet-address" readonly .value=${address} @focus=${(event) => event.currentTarget.select()} /><button class="button button-outline" @click=${() => app.copyText(address, 'Address copied.')}>Copy</button></div>
        <p class="copy-status" role="status">${app.copyMessage}</p>
        <p class="wallet-step-last">Then choose <strong>Connect your wallet</strong> and approve the request in your wallet.</p>
        <p class="wallet-safety">Keep your recovery phrase offline and never enter it on this website. Losing it may mean losing access to your wallet.</p>
        <p class="wallet-safety">For this prototype, use a test wallet with no real funds. Connecting does not create or unlock a vault.</p>
        <div class="wallet-help-actions"><button class="button button-outline" @click=${app.findWallets}>${icon(RefreshCw)} Check again</button></div>
      </div>`;
}

export function renderWalletView(app) {
    return html`<div class="subpage"><button class="back-link" @click=${() => app.navigate('home')}>${icon(ArrowLeft)} Back to home</button><div class="page-heading compact"><div><div class="eyebrow"><span class="eyebrow-line"></span> YOUR WALLET</div><h1>Make a connection<span class="accent-dot">.</span></h1><p>Connect a compatible Cardano wallet to get started.</p></div></div><div class="form-layout"><section class="form-panel"><div class="form-header"><div><span class="section-kicker">CARDANO WALLET</span><h2>${app.connectedWallet ? 'Connected wallet' : 'Choose your wallet'}</h2></div><span class="soft-status">${app.connectedWallet ? 'CONNECTED' : 'NOT CONNECTED'}</span></div><div class="notice">${icon(CircleHelp)}<span>Connecting proves control of this wallet address. It does not verify who you are, send a transaction, or publish anything.</span></div>${hasStepActivity(app.steps) ? renderConnectSteps(app.steps, app.stepDetails) : nothing}${app.connectedWallet ? html`<div class="connected-row"><span class="step-icon mint">${icon(Wallet)}</span><span class="step-copy"><strong>${app.connectedWallet}</strong><small>${app.network === 0 ? 'Testnet' : app.network === 1 ? 'Mainnet' : 'Unknown network'}</small></span>${icon(Check)}</div><button class="button button-outline disconnect" @click=${app.disconnect}>${icon(LogOut)} Disconnect from this page</button><p class="muted small">To revoke permission completely, use your wallet's connected-app settings.</p>${renderVaultPanel(app)}` : html`<p class="wallet-intro">Available in this browser</p>${app.wallets.length ? html`<div class="wallet-list">${app.wallets.map(wallet => html`<button class="wallet-row" ?disabled=${app.busy} @click=${() => app.connect(wallet)}><span class="wallet-symbol">${icon(Wallet)}</span><span><strong>${wallet.name}</strong><small>Cardano wallet</small></span>${icon(ChevronRight)}</button>`)}</div>` : app.walletFallback()}${app.busy ? html`<p class="muted" role="status">Waiting for wallet approval...</p>` : nothing}${app.error ? html`<p class="error" role="alert">${app.error}</p>` : nothing}`}</section><aside class="profile-aside wallet-aside"><span class="profile-aside-icon">${icon(ShieldCheck)}</span><span class="section-kicker">A LITTLE PEACE OF MIND</span><h2>Your keys stay with you.</h2><p>Closeby will never ask you to enter a wallet recovery phrase.</p><div class="aside-divider"></div><div class="aside-tip">${icon(LockKeyhole)} <span>Connecting does not publish your profile.</span></div></aside></div></div>`;
}
