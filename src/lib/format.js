/**
 * Shortens an address for display. Callers keep the full value for copying and tooltips.
 * @param {string} value
 * @param {{ head?: number, tail?: number }} [options]
 */
export function shortenAddress(value, { head = 10, tail = 6 } = {}) {
  if (!value || value.length <= head + tail + 1) return value ?? '';
  return `${value.slice(0, head)}…${value.slice(-tail)}`;
}
