import { vector2Equals } from '../../../godot/math/vector';
import { internalControlsOf } from './internalControls';
import type { NativeTheme } from './nativeTheme';
import { controlSolverRegistry, type SolveContext } from './solverRegistry';
import type { SolveNode } from './solveTree';

/** Controls whose Containers ask each of them again once one of them has another minimum size. */
interface AskedGroup {
  /** The members that measure again after their own resize. */
  remeasured: SolveNode[];
  /** The passes in which the load itself asks each member. */
  loadPasses: number;
  hasMemberThatWaits: boolean;
}

export type AskedGroups = ReadonlyMap<string, AskedGroup>;

// The load asks each Container twice, and once more for a Control that measures after the first sort.
const LOAD_PASSES = { immediately: 2, deferred: 3 };

/** The group of each Control by path, where a member learns of its own resize only when it is asked. */
export function askedGroups(roots: readonly SolveNode[], theme: NativeTheme): AskedGroups {
  const groups = new Map<string, AskedGroup>();
  const visit = (n: SolveNode, group: AskedGroup): void => {
    groups.set(n.path, group);
    if (controlSolverRegistry.readsTentativeRect(n)) join(group, n);
    const isContainer = controlSolverRegistry.containerLayout(n.node.type) !== undefined;
    const internals = internalControlsOf(n, theme).map((internal) => internal.node);
    for (const child of [...n.children, ...internals]) visit(child, isContainer ? group : emptyGroup());
  };
  for (const root of roots) visit(root, emptyGroup());
  return new Map([...groups].filter(([, group]) => group.hasMemberThatWaits));
}

const emptyGroup = (): AskedGroup => ({
  remeasured: [],
  loadPasses: LOAD_PASSES.immediately,
  hasMemberThatWaits: false,
});

function join(group: AskedGroup, n: SolveNode): void {
  const remeasure = controlSolverRegistry.remeasureOf(n.node.type);
  if (remeasure === 'whenAsked') {
    group.hasMemberThatWaits = true;
    return;
  }
  group.remeasured.push(n);
  group.loadPasses = Math.max(group.loadPasses, LOAD_PASSES[remeasure]);
}

/** `next`, the context of pass `pass`, with the minimum sizes of `last` for each group that nothing asks. */
export function withUnaskedMinimums(
  groups: AskedGroups,
  pass: number,
  last: SolveContext,
  next: SolveContext
): SolveContext {
  const isUnasked = ({ loadPasses, remeasured }: AskedGroup) =>
    pass > loadPasses &&
    remeasured.every((n) => vector2Equals(last.combinedMinimumSize(n), next.combinedMinimumSize(n)));
  const unasked = new Set([...new Set(groups.values())].filter(isUnasked));
  if (unasked.size === 0) return next;

  const contextOf = (n: SolveNode) => {
    const group = groups.get(n.path);
    return group && unasked.has(group) ? last : next;
  };
  return { ...next, combinedMinimumSize: (n) => contextOf(n).combinedMinimumSize(n) };
}
