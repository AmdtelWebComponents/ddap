// Minimal CBOR (RFC 8949) subset for COSE_Sign1 and COSE_Key. Indefinite lengths and tags are rejected.

const textDecoder = new TextDecoder('utf-8', { fatal: true });
const textEncoder = new TextEncoder();
const MAX_DEPTH = 8;

export function decodeCbor(bytes) {
  const state = { offset: 0 };
  const value = readItem(bytes, state, 0);
  if (state.offset !== bytes.length) throw new Error('Unexpected trailing CBOR data.');
  return value;
}

function readItem(bytes, state, depth) {
  if (depth > MAX_DEPTH) throw new Error('CBOR nesting too deep.');
  const initial = readByte(bytes, state);
  const major = initial >> 5;
  const info = initial & 0x1f;
  if (major === 7) return readSimple(info);
  if (info >= 28) throw new Error('Unsupported CBOR encoding.');
  const length = readArgument(bytes, state, info);

  switch (major) {
    case 0:
      return length;
    case 1:
      return -1 - length;
    case 2:
      return readRange(bytes, state, length).slice();
    case 3:
      return textDecoder.decode(readRange(bytes, state, length));
    case 4: {
      const items = [];
      for (let i = 0; i < length; i += 1) items.push(readItem(bytes, state, depth + 1));
      return items;
    }
    case 5: {
      const map = new Map();
      for (let i = 0; i < length; i += 1) {
        const key = readItem(bytes, state, depth + 1);
        map.set(key, readItem(bytes, state, depth + 1));
      }
      return map;
    }
    default:
      throw new Error('Unsupported CBOR major type.');
  }
}

function readByte(bytes, state) {
  if (state.offset >= bytes.length) throw new Error('Truncated CBOR data.');
  const byte = bytes[state.offset];
  state.offset += 1;
  return byte;
}

function readRange(bytes, state, length) {
  if (length > bytes.length - state.offset) throw new Error('Truncated CBOR data.');
  const range = bytes.subarray(state.offset, state.offset + length);
  state.offset += length;
  return range;
}

function readArgument(bytes, state, info) {
  if (info < 24) return info;
  const size = { 24: 1, 25: 2, 26: 4, 27: 8 }[info];
  const view = new DataView(new ArrayBuffer(8));
  readRange(bytes, state, size).forEach((byte, index) => view.setUint8(8 - size + index, byte));
  const high = view.getUint32(0);
  const low = view.getUint32(4);
  if (high > 0x1fffff) throw new Error('CBOR length too large.');
  return high * 2 ** 32 + low;
}

function readSimple(info) {
  if (info === 20) return false;
  if (info === 21) return true;
  if (info === 22) return null;
  throw new Error('Unsupported CBOR simple value.');
}

// Encodes arrays, maps, safe integers, byte strings, and text strings (COSE and pointer record data).
export function encodeCbor(value) {
  const parts = [];
  encodeInto(value, parts);
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function encodeInto(value, parts) {
  if (Array.isArray(value)) {
    parts.push(head(4, value.length));
    for (const item of value) encodeInto(item, parts);
  } else if (value instanceof Uint8Array) {
    parts.push(head(2, value.length), value);
  } else if (typeof value === 'string') {
    const encoded = textEncoder.encode(value);
    parts.push(head(3, encoded.length), encoded);
  } else if (value instanceof Map) {
    parts.push(head(5, value.size));
    for (const [key, item] of value) {
      encodeInto(key, parts);
      encodeInto(item, parts);
    }
  } else if (Number.isSafeInteger(value)) {
    parts.push(value < 0 ? head(1, -1 - value) : head(0, value));
  } else {
    throw new Error('Unsupported CBOR value for encoding.');
  }
}

function head(major, length) {
  if (length < 24) return Uint8Array.of((major << 5) | length);
  if (length < 0x100) return Uint8Array.of((major << 5) | 24, length);
  if (length < 0x10000) return Uint8Array.of((major << 5) | 25, length >> 8, length & 0xff);
  if (length < 0x100000000) {
    return Uint8Array.of((major << 5) | 26, length >>> 24, (length >> 16) & 0xff, (length >> 8) & 0xff, length & 0xff);
  }
  const out = new Uint8Array(9);
  out[0] = (major << 5) | 27;
  new DataView(out.buffer).setBigUint64(1, BigInt(length));
  return out;
}
