import { PROBE_TYPES, probeSignature } from '../../../../../scripts/godot-probes/probeShader.mjs';
import { FLOAT_LANES } from '../caseResources.mjs';

/** Vulkan sets no bound: any two floats pass, but a NaN still has to meet a NaN. */
export const UNBOUNDED = { ...FLOAT_LANES, ulps: 2 ** 32 };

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

/** Calls with a bound in ULPs. Their argument is any float whose result is finite. */
const BOUNDED_CALLS = [
  [/\bexp2?\s*\(/, EXP_ULPS],
  [/\bpow\s*\(/, POW_ULPS],
  [/\b(?:sinh|cosh)\s*\(/, COSH_ULPS],
  [/\btanh\s*\(/, TANH_ULPS],
  [/\b(?:asin|acos|atan)\s*\(/, ARC_ULPS],
];

/** Calls whose formula cancels, and OpFMod's discontinuity at floor: Vulkan gives no bound. */
const UNBOUNDED_CALLS = /\b(?:asinh|acosh|atanh|inverse|determinant|mod)\s*\(/;

const ANGLE_CALL = /\b(?:sin|cos|tan)\s*\(/g;

const LITERAL = /(?<![\w.])(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?[fFuU]*/g;

/** The text between the parenthesis that `start` opens and the one that closes it. */
function argumentAt(source, start) {
  let depth = 1;
  let end = start;
  while (depth > 0 && end < source.length) {
    if (source[end] === '(') depth++;
    else if (source[end] === ')') depth--;
    end++;
  }
  return source.slice(start, end - 1);
}

/** Whether an argument is built of literals inside [-pi, pi], with no input or variable in it. */
function isInsidePi(argument) {
  const literals = argument.match(LITERAL) ?? [];
  const rest = argument.replace(LITERAL, '').replace(/\w+\s*\(/g, '');
  return (
    !/[A-Za-z_]/.test(rest) && literals.every((literal) => Math.abs(Number.parseFloat(literal)) <= Math.PI)
  );
}

/** Vulkan bounds sin, cos and tan only inside [-pi, pi], so an argument not shown inside it is unbounded. */
function hasUnprovenAngle(source) {
  return Array.from(source.matchAll(ANGLE_CALL)).some(
    (call) => !isInsidePi(argumentAt(source, call.index + call[0].length))
  );
}

/** The `compare` entry for a float result of `source`: the loosest bound among the built-ins it calls. */
export function callClassTolerance(source) {
  if (UNBOUNDED_CALLS.test(source) || hasUnprovenAngle(source)) return UNBOUNDED;
  const ulps = Math.max(
    FLOAT_LANES.ulps,
    ...BOUNDED_CALLS.filter(([call]) => call.test(source)).map(([, bound]) => bound)
  );
  return { ...FLOAT_LANES, ulps };
}

/** Whether the result lanes are floats: a float type, or the bits of a float returned as they are. */
export function hasFloatLanes(source) {
  const { returns } = probeSignature(source);
  if (PROBE_TYPES[returns].scalar === 'float') return true;
  return /\bprobe\([^)]*\)\s*\{\s*return\s+floatBitsTo(?:Int|Uint)\(/.test(source);
}
