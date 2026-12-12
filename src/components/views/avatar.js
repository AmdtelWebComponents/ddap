import { html } from "lit";

/** Shows the avatar image when one is saved; otherwise the fallback content. */
export function renderAvatar(app, fallback) {
  return app.saved && app.profile.avatarUrl
    ? html`<img src=${app.profile.avatarUrl} alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" />`
    : fallback;
}
