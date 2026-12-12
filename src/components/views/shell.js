import { html, nothing } from "lit";
import { createElement, Heart, House, Menu, ShieldCheck, UserRound, Wallet, X } from "lucide";
import { renderAvatar } from "./avatar.js";

const icon = (node) => createElement(node, { class: "icon", "aria-hidden": "true" });

export function renderNavItem(app, view, label, node) {
    return html`<button class="nav-item ${app.view === view ? 'active' : ''}" @click=${() => app.navigate(view)} aria-current=${app.view === view ? 'page' : nothing}>${icon(node)}<span>${label}</span>${app.view === view ? html`<span class="nav-dot"></span>` : nothing}</button>`;
}

export function renderRender(app) {
    return html`
      <div class="app-shell">
        <aside class="sidebar ${app.menuOpen ? 'is-open' : ''}">
          <div class="brand-row"><button class="brand" @click=${() => app.navigate('home')} aria-label="Closeby home"><span class="brand-mark">${icon(Heart)}</span><span>closeby<span class="brand-period">.</span></span></button><button class="icon-button close-menu" @click=${() => { app.menuOpen = false; }} aria-label="Close menu" title="Close menu">${icon(X)}</button></div>
          <div class="sidebar-label">YOUR SPACE</div>
          <nav aria-label="Main navigation">
            ${app.navItem('home', 'Home', House)}
            ${app.navItem('profile', 'My profile', UserRound)}
            ${app.navItem('wallet', 'My wallet', Wallet)}
          </nav>
          <div class="sidebar-bottom">
            <div class="side-note"><span class="side-note-icon">${icon(ShieldCheck)}</span><div><strong>Your space, your pace.</strong><p>A little more intention, a little less noise.</p></div></div>
            <div class="side-footer"><span>Made for connection</span><span>v0.1</span></div>
          </div>
        </aside>
        ${app.menuOpen ? html`<button class="scrim" @click=${() => { app.menuOpen = false; }} aria-label="Close menu"></button>` : nothing}
        <main class="main-area">
          <header class="topbar"><div class="topbar-left"><button class="icon-button menu-button" @click=${() => { app.menuOpen = true; }} aria-label="Open menu" title="Open menu">${icon(Menu)}</button><span class="mobile-brand">closeby<span>.</span></span><span class="breadcrumb">Your space <span>/</span> <strong>${app.view === 'home' ? 'Home' : app.view === 'profile' ? 'My profile' : 'My wallet'}</strong></span></div><div class="topbar-right"><span class="prototype-badge"><span></span> Prototype</span><button class="avatar-button" @click=${() => app.navigate('profile')} aria-label="Open my profile" title="My profile">${renderAvatar(app, app.saved ? app.profile.displayName.charAt(0).toUpperCase() : icon(UserRound))}</button></div></header>
          <div class="content">${app.view === 'home' ? app.home() : app.view === 'profile' ? app.profileView() : app.walletView()}</div>
        </main>
      </div>`;
}
