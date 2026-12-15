import { PROBE_TYPES, probeSignature } from './probeShader.mjs';

/** Whether the probe of `source` returns floats, whose NaN lanes agree whatever their bits. */
export const returnsFloat = (source) => PROBE_TYPES[probeSignature(source).returns].scalar === 'float';

/** Whether lane bits `bits` are a NaN of any sign and payload. */
export const isNaNBits = (bits) => (bits & 0x7f800000) === 0x7f800000 && (bits & 0x7fffff) !== 0;

/** Whether lane bits `got` agree with Godot's `want`. An int, uint or bool lane agrees bit for bit. */
export const lanesAgree = (want, got, isFloat) =>
  want === got || (isFloat && isNaNBits(want) && isNaNBits(got));

const SIGN_BIT = 0x80000000;

/** The steps between two floats' bits, counted through zero: the bits order as the floats do. */
export function ulpDistanceThroughZero(a, b) {
  const ordered = (bits) => (bits & SIGN_BIT ? -(bits & ~SIGN_BIT) : bits);
  return Math.abs(ordered(a) - ordered(b));
}

/** The steps between two floats' bits, or Infinity across signs: the two zeros are a sign apart. */
export function ulpDistance(a, b) {
  if (a === b) return 0;
  const signsDiffer = a >>> 31 !== b >>> 31;
  const bothZero = ((a | b) & ~SIGN_BIT) === 0;
  return signsDiffer || bothZero ? Infinity : ulpDistanceThroughZero(a, b);
}
