const encoder = new TextEncoder();

/** @param {string} text */
export const utf8 = (text) => encoder.encode(text);

/** @param {number} length */
export function randomBytes(length) {
  return crypto.getRandomValues(new Uint8Array(length));
}

/** @param {Uint8Array[]} parts */
export function concatBytes(...parts) {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

/** @param {Uint8Array} bytes */
export function toBase64(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/** @param {unknown} value */
export function fromBase64(value) {
  if (typeof value !== 'string') throw new Error('Unsupported vault file.');
  return Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
}

/** Zeroes buffers in place; JavaScript cannot erase copies made by GC or library internals. @param {(Uint8Array | undefined)[]} arrays */
export function wipe(...arrays) {
  for (const array of arrays) array?.fill(0);
}
