const STORAGE_BUFFER = 'storage buffer';

/** The bytes of a 32-bit word. */
export const WORD_BYTES = 4;

/** The file name a case gives its one shader. */
export const SHADER = 'shader.glsl';

/** Vulkan's precision for the float built-ins: a few units in the last place, or 2^-11 near zero. */
export const FLOAT_LANES = { ulps: 16, absolute: 2 ** -11 };

/** The hex of a typed array's bytes. */
export const hexOf = (bytes) => Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('hex');

/** A writable buffer of `byteCount` zero bytes at `set` and `binding`. */
export const zeroBuffer = (set, binding, byteCount) => ({
  set,
  binding,
  type: STORAGE_BUFFER,
  bytes: '00'.repeat(byteCount),
});

/** The little-endian bytes of 32-bit unsigned `words`. */
export const wordsHex = (words) => hexOf(new Uint32Array(words));

/** The little-endian bytes of 32-bit floats. */
export const floatsHex = (floats) => hexOf(new Float32Array(floats));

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
  hexOf(Uint8Array.from({ length: count }, (_, index) => (index * 37 + 11) & 255));

/** Floats from -1 to 1.75 in eighths, exact in every float format. */
export const patternFloats = (count) =>
  floatsHex(Array.from({ length: count }, (_, index) => ((index * 7) % 23) / 8 - 1));
