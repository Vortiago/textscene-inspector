import { PROBE_TYPES, probeSignature } from '../../../../../scripts/godot-probes/probeShader.mjs';
import { UNBOUNDED_CLASS } from '../../random/callClasses.mjs';
import { FLOAT_LANES } from '../caseResources.mjs';

/** Vulkan sets no bound: any two floats pass, and a cancelling call may leave a NaN against a number. */
export const UNBOUNDED = { ...FLOAT_LANES, ulps: 2 ** 32, nanAgainstNumber: true };

/** Vulkan's exp and exp2 error, 3 + 2|x| ULP, at the largest |x| that keeps exp2 finite. */
const EXP_ULPS = 3 + 2 * 128;

/** Vulkan's sinh and cosh, inherited from exp: 3 + 2|x| ULP up to the |x| of 89 where exp overflows. */
const COSH_ULPS = 3 + 2 * 89;

/** Vulkan's tanh, sinh / cosh: both errors, and a division of 2.5 ULP. */
const TANH_ULPS = 2 * COSH_ULPS + 3;

/** Vulkan's pow, exp2(y log2 x): exp2's error and log2's 3 ULP, each at |y log2 x| up to 149. */
const POW_ULPS = 3 + 2 * 149 + 3 * 149;

/** Vulkan's atan, and asin and acos inherited from it: 4096 ULP. */
const ARC_ULPS = 4096;

/** The bound of each class of call that the program generator names, in ULPs. */
const ULPS_OF_CLASS = {
  exp: EXP_ULPS,
  pow: POW_ULPS,
  hyperbolic: COSH_ULPS,
  tanh: TANH_ULPS,
  arc: ARC_ULPS,
};

/** The `compare` entry for a float result of a program whose built-in calls have `callClasses`. */
export function floatLaneTolerance(callClasses) {
  if (callClasses.includes(UNBOUNDED_CLASS)) return UNBOUNDED;
  const ulps = Math.max(FLOAT_LANES.ulps, ...callClasses.map((callClass) => ULPS_OF_CLASS[callClass]));
  return { ...FLOAT_LANES, ulps };
}

/** An integer or boolean lane that an unbounded float call feeds has no bound either, so any value passes. */
export function integerLaneTolerance(callClasses) {
  return callClasses.includes(UNBOUNDED_CLASS) ? 'unbounded' : undefined;
}

/** Whether the result lanes are floats: a float type, or the bits of a float returned as they are. */
export function hasFloatLanes(source) {
  const { returns } = probeSignature(source);
  if (PROBE_TYPES[returns].scalar === 'float') return true;
  return /\bprobe\([^)]*\)\s*\{\s*return\s+floatBitsTo(?:Int|Uint)\(/.test(source);
}
