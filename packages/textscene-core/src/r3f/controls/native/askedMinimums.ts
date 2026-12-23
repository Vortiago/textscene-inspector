import { vector2Equals, type Vector2 } from '../../../godot/math/vector';
import { internalControlsOf } from './internalControls';
import type { NativeTheme } from './nativeTheme';
import { controlSolverRegistry, type SolveContext } from './solverRegistry';
import { isVisibleInTree, type SolveNode } from './solveTree';

/** A Container, which asks its children for their minimum sizes again once one tells it of another. */
interface Asker {
  parent: Asker | undefined;
  /** The children that tell of the minimum size a sort gives them before the next sort. */
  controls: SolveNode[];
  /** The children that sort in between, so they tell of it after the next sort. */
  containers: SolveNode[];
}

interface Askers {
  /** Each Container, after the one it is in. */
  all: readonly Asker[];
  /** The Container of each Control by path. */
  byChild: ReadonlyMap<string, Asker>;
}

/** The minimum size that each Container last told its own Container, by path. */
type ToldMinimums = Map<string, Vector2>;

/** Gives each pass after `loading` its minimum sizes: the last ones where no Container asks again. */
export function askedMinimums(
  roots: readonly SolveNode[],
  loading: SolveContext
): (measured: SolveContext) => SolveContext {
  const askers = askersOf(roots, loading.theme);
  const containers = askers.all.flatMap((asker) => asker.containers);
  const told: ToldMinimums = new Map(containers.map((n) => [n.path, loading.combinedMinimumSize(n)]));
  let last: SolveContext | undefined;
  return (measured) => {
    if (last) {
      last = withHeldMinimums(askers, askingAgain(askers, told, last, measured), last, measured);
      return last;
    }
    for (const n of containers) {
      if (measuresAtFirstSort(n, loading, measured)) told.set(n.path, measured.combinedMinimumSize(n));
    }
    last = measured;
    return last;
  };
}

function askersOf(roots: readonly SolveNode[], theme: NativeTheme): Askers {
  const all: Asker[] = [];
  const byChild = new Map<string, Asker>();
  const visit = (n: SolveNode, parent?: Asker): void => {
    const isContainer = controlSolverRegistry.containerLayout(n.node.type) !== undefined;
    if (parent) {
      byChild.set(n.path, parent);
      if (tellsOfItsMinimum(n)) (isContainer ? parent.containers : parent.controls).push(n);
    }
    const asker: Asker | undefined = isContainer ? { parent, controls: [], containers: [] } : undefined;
    if (asker) all.push(asker);
    const internals = internalControlsOf(n, theme).map((internal) => internal.node);
    for (const child of [...n.children, ...internals]) visit(child, asker);
  };
  for (const root of roots) visit(root);
  return { all, byChild };
}

// `control.cpp:1696`
const tellsOfItsMinimum = (n: SolveNode): boolean =>
  isVisibleInTree(n) && controlSolverRegistry.remeasureOf(n.node.type) !== 'whenAsked';

/** Whether the first sort gives `n` another width than the load, for a type that measures again only then. */
function measuresAtFirstSort(n: SolveNode, loading: SolveContext, measured: SolveContext): boolean {
  if (controlSolverRegistry.remeasureOf(n.node.type) !== 'afterAnotherWidth') return false;
  const loadedWidth = Math.max(loading.entered?.(n)?.rect().w ?? 0, loading.combinedMinimumSize(n).x);
  return measured.tentativeRect?.(n)?.w !== loadedWidth;
}

/** The Containers that ask for the minimum sizes of `measured`. A Container in one of them is asked too. */
function askingAgain(
  { all }: Askers,
  told: ToldMinimums,
  last: SolveContext,
  measured: SolveContext
): ReadonlySet<Asker> {
  const isAnother = (size: Vector2 | undefined, n: SolveNode) =>
    size === undefined || !vector2Equals(size, measured.combinedMinimumSize(n));
  const asking = new Set<Asker>();
  for (const asker of all) {
    const tellers = asker.containers.filter((n) => isAnother(told.get(n.path), n));
    for (const n of tellers) told.set(n.path, measured.combinedMinimumSize(n));
    const isTold =
      tellers.length > 0 || asker.controls.some((n) => isAnother(last.combinedMinimumSize(n), n));
    if (isTold || (asker.parent && asking.has(asker.parent))) asking.add(asker);
  }
  return asking;
}

function withHeldMinimums(
  { all, byChild }: Askers,
  asking: ReadonlySet<Asker>,
  last: SolveContext,
  measured: SolveContext
): SolveContext {
  if (asking.size === all.length) return measured;
  const contextOf = ({ path }: SolveNode) => {
    const asker = byChild.get(path);
    return asker && !asking.has(asker) ? last : measured;
  };
  return { ...measured, combinedMinimumSize: (n) => contextOf(n).combinedMinimumSize(n) };
}
