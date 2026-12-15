import { treeNodes } from './programTree.mjs';

/** The class of each built-in whose Vulkan error has a bound in ULPs, by its name. */
const BOUNDED_CLASS_OF = {
  exp: 'exp',
  exp2: 'exp',
  pow: 'pow',
  sinh: 'hyperbolic',
  cosh: 'hyperbolic',
  tanh: 'tanh',
  asin: 'arc',
  acos: 'arc',
  atan: 'arc',
};

/** Built-ins that cancel or overflow, and OpFMod's discontinuity at floor: Vulkan gives no bound. */
const UNBOUNDED_CALLS = new Set(['asinh', 'acosh', 'atanh', 'inverse', 'determinant', 'mod', 'refract']);

/** The class of a call that Vulkan gives no bound. */
export const UNBOUNDED_CLASS = 'unbounded';

const ANGLE_CALLS = new Set(['sin', 'cos', 'tan']);

/** Whether a tree holds only literals inside [-pi, pi]: Vulkan bounds an angle call only there. */
const isInsidePi = (node) =>
  treeNodes(node).every(
    (each) =>
      each.kind !== 'parameter' &&
      (each.kind !== 'literal' || Math.abs(Number.parseFloat(each.text)) <= Math.PI)
  );

function classOfCall(call) {
  if (UNBOUNDED_CALLS.has(call.name)) return UNBOUNDED_CLASS;
  if (ANGLE_CALLS.has(call.name)) return call.args.every(isInsidePi) ? undefined : UNBOUNDED_CLASS;
  return BOUNDED_CLASS_OF[call.name];
}

/** The classes of the built-in calls in `tree`, each once: what bounds the error of its result. */
export function callClassesOf(tree) {
  const classes = treeNodes(tree).flatMap((node) => (node.kind === 'call' ? [classOfCall(node)] : []));
  return [...new Set(classes.filter((callClass) => callClass !== undefined))];
}
