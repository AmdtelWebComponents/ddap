import { html, nothing } from "lit";
import { createElement, ArrowLeft, ArrowRight, Check, ChevronRight, CircleHelp, LockKeyhole, LogOut, RefreshCw, ShieldCheck, Wallet } from "lucide";
import { renderVaultPanel } from "./vault.js";
import { renderConnectSteps } from "./steps.js";
import { hasStepActivity } from "../../lib/connect-steps.js";

const icon = (node) => createElement(node, { class: "icon", "aria-hidden": "true" });

const openWalletExplainer = (event) => event.currentTarget.closest(".wallet-help")?.querySelector("dialog")?.showModal();

export function renderWalletFallback(app) {
    const address = `${window.location.origin}${window.location.pathname}`;
    return html`
      <div class="wallet-help">
        <div class="wallet-help-heading"><span class="wallet-help-icon">${icon(Wallet)}</span><div><h3>No wallet found</h3><p>A wallet is an app that holds your keys. Here you use it to approve connections instead of creating a password.</p></div></div>
        <div class="wallet-explain">
          <h4>New to wallets?</h4>
          <ul class="wallet-points">
            <li><strong>You keep the keys.</strong> A password is held by a service that can reset it. A wallet is yours, and nobody can reset it for you.</li>
            <li><strong>Nothing is shared by default.</strong> Connecting asks you to approve a message. It does not give this app your name or email.</li>
            <li><strong>You carry the responsibility.</strong> If you lose your recovery phrase, nobody can restore access, including us.</li>
          </ul>
          <button class="button button-plain small" type="button" @click=${openWalletExplainer}>Learn more about wallets and blockchains</button>
        </div>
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
        <dialog class="help-dialog" aria-labelledby="wallet-explainer-heading">
          <form method="dialog" class="r2-guide-close"><button class="button button-plain" aria-label="Close explanation">Close</button></form>
          <h3 id="wallet-explainer-heading">Wallets and blockchains, in plain words</h3>
          <h4>What a wallet does</h4>
          <p>A wallet keeps your keys. A key is a long secret that proves you control an account. The wallet signs requests with it, so you approve each connection yourself.</p>
          <h4>How it differs from a usual login</h4>
          <table class="small r2-field-map">
            <thead><tr><th scope="col"></th><th scope="col">Email and password</th><th scope="col">Wallet</th></tr></thead>
            <tbody>
              <tr><th scope="row">Who holds the account</th><td>The service</td><td>You</td></tr>
              <tr><th scope="row">Forgotten access</th><td>Reset by email</td><td>Restored only with your recovery phrase</td></tr>
              <tr><th scope="row">Details to sign up</th><td>Usually an email and a name</td><td>None needed to connect</td></tr>
              <tr><th scope="row">If access is lost</th><td>The service can often help</td><td>Nobody can recover it for you</td></tr>
            </tbody>
          </table>
          <h4>Your recovery phrase</h4>
          <p>A new wallet shows a list of words. Write them down and keep them offline. Anyone with the words can take the wallet, so never type them into a website, including this one.</p>
          <h4>What a blockchain is</h4>
          <p>A blockchain is a shared record kept by many computers at once. Each new entry links to the ones before it, so quietly changing old entries is very hard. Cardano is the blockchain these wallets use.</p>
          <h4>What this prototype does</h4>
          <p>It asks your wallet to sign a message to prove you control an address. It does not send transactions or write your profile to the blockchain. Your profile is encrypted and stored separately.</p>
          <h4>Costs and risks</h4>
          <p>Some blockchain actions cost a small fee. This prototype does not ask for one. Try it with a test wallet that holds no real funds.</p>
        </dialog>
      </div>`;
}

export function renderWalletView(app) {
    return html`<div class="subpage"><button class="back-link" @click=${() => app.navigate('home')}>${icon(ArrowLeft)} Back to home</button><div class="page-heading compact"><div><div class="eyebrow"><span class="eyebrow-line"></span> YOUR WALLET</div><h1>Make a connection<span class="accent-dot">.</span></h1><p>Connect a compatible Cardano wallet to get started.</p></div></div><div class="form-layout"><section class="form-panel"><div class="form-header"><div><span class="section-kicker">CARDANO WALLET</span><h2>${app.connectedWallet ? 'Connected wallet' : 'Choose your wallet'}</h2></div><span class="soft-status">${app.connectedWallet ? 'CONNECTED' : 'NOT CONNECTED'}</span></div><div class="notice">${icon(CircleHelp)}<span>Connecting proves control of this wallet address. It does not verify who you are, send a transaction, or publish anything.</span></div>${hasStepActivity(app.steps) ? renderConnectSteps(app.steps, app.stepDetails) : nothing}${app.connectedWallet ? html`<div class="connected-row"><span class="step-icon mint">${icon(Wallet)}</span><span class="step-copy"><strong>${app.connectedWallet}</strong><small>${app.network === 0 ? 'Testnet' : app.network === 1 ? 'Mainnet' : 'Unknown network'}</small></span>${icon(Check)}</div><button class="button button-outline disconnect" @click=${app.disconnect}>${icon(LogOut)} Disconnect from this page</button><p class="muted small">To revoke permission completely, use your wallet's connected-app settings.</p>${renderVaultPanel(app)}` : html`<p class="wallet-intro">Available in this browser</p>${app.wallets.length ? html`<div class="wallet-list">${app.wallets.map(wallet => html`<button class="wallet-row" ?disabled=${app.busy} @click=${() => app.connect(wallet)}><span class="wallet-symbol">${icon(Wallet)}</span><span><strong>${wallet.name}</strong><small>Cardano wallet</small></span>${icon(ChevronRight)}</button>`)}</div>` : app.walletFallback()}${app.busy ? html`<p class="muted" role="status">Waiting for wallet approval...</p>` : nothing}${app.error ? html`<p class="error" role="alert">${app.error}</p>` : nothing}`}</section><aside class="profile-aside wallet-aside"><span class="profile-aside-icon">${icon(ShieldCheck)}</span><span class="section-kicker">A LITTLE PEACE OF MIND</span><h2>Your keys stay with you.</h2><p>Closeby will never ask you to enter a wallet recovery phrase.</p><div class="aside-divider"></div><div class="aside-tip">${icon(LockKeyhole)} <span>Connecting does not publish your profile.</span></div></aside></div></div>`;
}
