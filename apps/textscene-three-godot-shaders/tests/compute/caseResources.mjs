const STORAGE_BUFFER = 'storage buffer';

/** A writable buffer of `byteCount` zero bytes at `set` and `binding`. */
export const zeroBuffer = (set, binding, byteCount) => ({
  set,
  binding,
  type: STORAGE_BUFFER,
  bytes: '00'.repeat(byteCount),
});

/** The little-endian bytes of 32-bit unsigned `words`. */
export const wordsHex = (words) => Buffer.from(new Uint8Array(new Uint32Array(words).buffer)).toString('hex');

/** The little-endian bytes of 32-bit floats. */
export const floatsHex = (floats) =>
  Buffer.from(new Uint8Array(new Float32Array(floats).buffer)).toString('hex');

/** An image or a texture of `format` at set 0 and `binding`. */
export const image = (binding, format, width, height, bytes, type = 'image') => ({
  set: 0,
  binding,
  type,
  format,
  width,
  height,
  bytes,
});

/** Bytes that differ from texel to texel and channel to channel, so a misplaced texel shows. */
export const patternBytes = (count) =>
  Buffer.from(Array.from({ length: count }, (_, index) => (index * 37 + 11) & 255)).toString('hex');

/** Floats from -1 to 1.75 in eighths, exact in every float format. */
export const patternFloats = (count) =>
  floatsHex(Array.from({ length: count }, (_, index) => ((index * 7) % 23) / 8 - 1));
