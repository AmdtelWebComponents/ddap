import { html, nothing } from "lit";
import { createElement, Circle, CircleCheck, LoaderCircle, X } from "lucide";
import { CONNECT_STEPS, describeRetrieval } from "../../lib/connect-steps.js";

const icon = (node) => createElement(node, { class: "icon", "aria-hidden": "true" });

const STATUS_ICONS = { idle: Circle, pending: LoaderCircle, success: CircleCheck, error: X };
const STATUS_TEXT = { idle: "not started", pending: "in progress", success: "done", error: "failed" };

function renderStep(id, label, steps, details) {
  const note = describeRetrieval(details[id]);
  return html`
    <li data-status=${steps[id]}>${icon(STATUS_ICONS[steps[id]])}<span>${label}</span><span class="visually-hidden">: ${STATUS_TEXT[steps[id]]}</span>${note ? html`<span class="small muted">${note}</span>` : nothing}</li>`;
}

/** Stage checklist; stays open by default and the user can collapse it. `details` holds per-stage notes such as the serving gateway. */
export function renderConnectSteps(steps, details = {}) {
  return html`
    <details class="connect-steps" open>
      <summary>Connection steps</summary>
      <ol>
        ${CONNECT_STEPS.map(({ id, label }) => renderStep(id, label, steps, details))}
      </ol>
    </details>`;
}
