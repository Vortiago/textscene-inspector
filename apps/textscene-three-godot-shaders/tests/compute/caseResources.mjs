/** The bytes a compute case binds, as the hex its JSON keeps. */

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
