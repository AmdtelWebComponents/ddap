import { html, nothing } from "lit";
import { createElement, ArrowRight, ChevronRight, Compass, LockKeyhole, MessageCircle, ShieldCheck, Sparkles, UserRound, Wallet } from "lucide";
import { renderAvatar } from "./avatar.js";

const icon = (node) => createElement(node, { class: "icon", "aria-hidden": "true" });

/** Profiles need a connected wallet, so profile entry points go to My wallet first. */
const profileRoute = (app) => (app.connectedWallet ? "profile" : "wallet");

export function renderHome(app) {
    return html`
      <div class="page-heading"><div><div class="eyebrow"><span class="eyebrow-line"></span> YOUR SPACE TO CONNECT</div><h1>${app.saved ? html`Welcome, ${app.profile.displayName}.` : 'Welcome to Closeby.'}</h1><p>A little space for more meaningful connections.</p></div><div class="date-stamp"><span>GOOD TO HAVE YOU HERE</span>${icon(Sparkles)}</div></div>
      <div class="dashboard-grid">
        <section class="main-column">
          <div class="feature"><div class="feature-copy"><span class="feature-label">A DIFFERENT KIND OF DATING</span><h2>Connection starts<br />with being you<span>.</span></h2><p>Take your time. Show up as yourself. The rest can follow.</p><button class="button button-light" @click=${() => app.navigate(profileRoute(app))}>${app.connectedWallet ? (app.saved ? 'Edit your profile' : 'Create your profile') : 'Connect wallet to start'} ${icon(ArrowRight)}</button></div><div class="feature-image" role="img" aria-label="Friends enjoying time together"></div><span class="image-caption">A LITTLE CLOSER, AT YOUR OWN PACE</span></div>
          <div class="section-heading"><div><span class="section-kicker">A GOOD PLACE TO START</span><h2>Make yourself at home</h2></div><span class="section-count">01 / 02</span></div>
          <div class="steps">
            <button class="step-row" @click=${() => app.navigate(profileRoute(app))}><span class="step-icon peach">${icon(UserRound)}</span><span class="step-copy"><strong>${app.connectedWallet ? (app.saved ? 'Your profile is started' : 'Create your profile') : 'Connect a wallet first'}</strong><small>${app.connectedWallet ? (app.saved ? 'Edit the details in your vault' : 'Start with the little things that make you, you') : 'Profiles are saved in a vault unlocked by your wallet'}</small></span><span class="step-status">${app.saved ? 'SAVED' : 'GET STARTED'}</span>${icon(ChevronRight)}</button>
            <button class="step-row" @click=${() => app.navigate('wallet')}><span class="step-icon mint">${icon(Wallet)}</span><span class="step-copy"><strong>${app.connectedWallet ? 'Wallet connected' : 'Connect your wallet'}</strong><small>${app.connectedWallet || 'Connect a Cardano wallet when you are ready'}</small></span><span class="step-status">${app.connectedWallet ? 'CONNECTED' : 'CONNECT'}</span>${icon(ChevronRight)}</button>
          </div>
          <div class="coming-up"><div><span class="section-kicker">DOWN THE ROAD</span><h2>More room for connection.</h2><p>Discovery and conversations are still in the works.</p></div><div class="coming-icons"><span>${icon(Compass)}</span><span>${icon(MessageCircle)}</span></div></div>
        </section>
        <aside class="right-column" aria-label="Your account overview">
          <section class="profile-card"><div class="card-top"><span>YOUR PROFILE</span><span class="soft-status">${app.saved ? 'SAVED' : 'NOT STARTED'}</span></div><div class="profile-center"><div class="profile-avatar">${renderAvatar(app, app.saved ? app.profile.displayName.charAt(0).toUpperCase() : icon(UserRound))}</div><h2>${app.saved ? app.profile.displayName : 'A little about you'}</h2><p>${app.saved ? (app.profile.bio || 'Your profile') : 'Your story starts here.'}</p><button class="button button-outline" @click=${() => app.navigate(profileRoute(app))}>${app.connectedWallet ? (app.saved ? 'Edit profile' : 'Set up profile') : 'Connect wallet'} ${icon(ArrowRight)}</button></div><div class="profile-footer"><span>${icon(LockKeyhole)} Encrypted vault</span><span>${app.saved ? '1 / 1' : '0 / 1'}</span></div></section>
          <section class="privacy-panel"><div class="privacy-icon">${icon(ShieldCheck)}</div><span class="section-kicker">A NOTE ON PRIVACY</span><h2>Start small.<br />Share on your terms.</h2><p>This is an early prototype. Use fictional details only. Your profile is encrypted with your passphrase, stored on IPFS, and can only be read after you unlock your vault.</p><button class="text-link" @click=${() => app.navigate(profileRoute(app))}>${app.connectedWallet ? 'View your profile' : 'Connect a wallet'} ${icon(ArrowRight)}</button></section>
          <div class="side-quote"><span>"</span><p>Good things begin with a hello.</p><span class="quote-spark">${icon(Sparkles)}</span></div>
        </aside>
      </div>`;
}
