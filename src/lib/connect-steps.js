// Ordered connect and unlock stages. Each stage is idle, pending, success, or error.
export const CONNECT_STEPS = [
  { id: 'wallet', label: 'Wallet approved' },
  { id: 'sign-in', label: 'Sign-in proven' },
  { id: 'keys', label: 'Vault keys derived' },
  { id: 'local', label: 'This device checked' },
  { id: 'pointer', label: 'Network pointer found' },
  { id: 'blob', label: 'Encrypted copy downloaded' },
  { id: 'decrypt', label: 'Vault opened' },
  { id: 'ready', label: 'Ready' },
];

/** @returns {Record<string, 'idle' | 'pending' | 'success' | 'error'>} */
export function emptySteps() {
  return Object.fromEntries(CONNECT_STEPS.map(({ id }) => [id, 'idle']));
}

/** Returns a new steps object; unknown ids are ignored so service changes cannot break the list. */
export function setStep(steps, id, status) {
  if (!Object.hasOwn(steps, id)) return steps;
  return { ...steps, [id]: status };
}

/** Marks any step still pending as failed, so the last attempted stage shows the error. */
export function failPendingSteps(steps) {
  return Object.fromEntries(Object.entries(steps).map(([id, status]) => [id, status === 'pending' ? 'error' : status]));
}

/** @param {Record<string, string>} steps */
export function hasStepError(steps) {
  return Object.values(steps).includes('error');
}

/** @param {Record<string, string>} steps */
export function hasStepActivity(steps) {
  return Object.values(steps).some((status) => status !== 'idle');
}

/**
 * Says which gateway served the packet, or lists every failure.
 * @param {{ gateway?: string | null, dedicated?: boolean, failures?: { gateway: string, reason: string }[] } | null} [detail]
 */
export function describeRetrieval(detail) {
  if (detail?.gateway) {
    return detail.dedicated ? `Retrieved via dedicated gateway (${detail.gateway})` : `Retrieved via public gateway (${detail.gateway})`;
  }
  if (detail?.failures?.length) {
    return `All gateways failed: ${detail.failures.map(({ gateway, reason }) => `${gateway} (${reason})`).join('; ')}`;
  }
  return '';
}

/** Vault panel warning when a public gateway served the packet. */
export function publicGatewayNote(detail) {
  if (!detail?.gateway || detail.dedicated) return '';
  return 'Served by a public gateway, which may be rate limited or blocked by the browser. Configure a dedicated gateway for reliable reads.';
}
