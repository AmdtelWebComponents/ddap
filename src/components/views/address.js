import { html } from "lit";
import { createElement, Copy } from "lucide";
import { shortenAddress } from "../../lib/format.js";

const icon = (node) => createElement(node, { class: "icon", "aria-hidden": "true" });

/** Short address with the full value on hover or focus, and a copy button. */
export function renderAddress(app, value, label) {
  return html`
    <span class="address-row">
      <span class="address-short" tabindex="0">${shortenAddress(value)}<span class="address-full" role="tooltip">${value}</span></span>
      <button class="icon-button copy-button" type="button" title="Copy ${label.toLowerCase()}" aria-label="Copy ${label.toLowerCase()}" @click=${() => app.copyText(value, `${label} copied.`)}>${icon(Copy)}</button>
    </span>`;
}
