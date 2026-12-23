import { VECTOR2_ZERO, vector2Equals, type Vector2 } from '../../../godot/math/vector';
import { internalControlsOf } from './internalControls';
import type { NativeTheme } from './nativeTheme';
import { controlSolverRegistry, type SolveContext } from './solverRegistry';
import { isVisibleInTree, type SolveNode } from './solveTree';

/** A Container, which asks its children for their minimum sizes again once one tells it of another. */
interface Asker {
  parent: Asker | undefined;
  /** The children that tell of the minimum size a sort gives them. */
  tellers: SolveNode[];
  /** Whether it has sorted twice once the load is over, so it asks for the sizes of its first sort. */
  sortsWhenReady: boolean;
}

interface Askers {
  /** Each Container, after the one it is in. */
  all: readonly Asker[];
  /** The Container of each Control by path. */
  byChild: ReadonlyMap<string, Asker>;
}

/** The minimum size that each Control told its Container last, by path. */
// `control.cpp:1669`
type ToldMinimums = Map<string, Vector2>;

/** The minimum sizes of the passes after the load. */
interface AskedMinimums {
  /** The minimum sizes of the next pass: the last ones where no Container asks for those of `measured`. */
  next(measured: SolveContext): SolveContext;
  /** Whether a child has yet to tell of its size in the last pass, so another pass can differ. */
  hasNews(): boolean;
}

export function askedMinimums(roots: readonly SolveNode[], loading: SolveContext): AskedMinimums {
  const askers = askersOf(roots, loading.theme);
  const told: ToldMinimums = new Map();
  let last: { held: SolveContext; measured: SolveContext } | undefined;
  return {
    next(measured) {
      const asking = last
        ? askingAgain(askers, told, measured)
        : askingAtFirst(askers, told, afterFirstSort(loading, measured));
      last = { held: withHeldMinimums(askers, asking, last?.held ?? loading, measured), measured };
      return last.held;
    },
    hasNews: () => {
      const measured = last?.measured ?? loading;
      return askers.all.some(({ tellers }) => tellers.some((n) => isNews(told, n, measured)));
    },
  };
}

const isNews = (told: ToldMinimums, n: SolveNode, measured: SolveContext): boolean =>
  !vector2Equals(told.get(n.path) ?? VECTOR2_ZERO, measured.combinedMinimumSize(n));

const isContainer = ({ node }: SolveNode): boolean =>
  controlSolverRegistry.containerLayout(node.type) !== undefined;

function askersOf(roots: readonly SolveNode[], theme: NativeTheme): Askers {
  const all: Asker[] = [];
  const byChild = new Map<string, Asker>();
  const visit = (n: SolveNode, parent?: Asker): void => {
    if (parent) {
      byChild.set(n.path, parent);
      if (tellsOfItsMinimum(n)) parent.tellers.push(n);
    }
    const asker = isContainer(n) ? askerOf(n, parent) : undefined;
    if (asker) all.push(asker);
    const internals = internalControlsOf(n, theme).map((internal) => internal.node);
    for (const child of [...n.children, ...internals]) visit(child, asker);
  };
  for (const root of roots) visit(root);
  return { all, byChild };
}

const askerOf = ({ node }: SolveNode, parent?: Asker): Asker => ({
  parent,
  tellers: [],
  sortsWhenReady: controlSolverRegistry.sortsWhenReady(node.type),
});

// `control.cpp:1696`
const tellsOfItsMinimum = (n: SolveNode): boolean =>
  isVisibleInTree(n) && controlSolverRegistry.remeasureOf(n.node.type) !== 'whenAsked';

/** The minimum sizes that the Controls tell of after the first sort. A Container has yet to sort by then. */
function afterFirstSort(loading: SolveContext, measured: SolveContext): SolveContext {
  const contextOf = (n: SolveNode) =>
    isContainer(n) && !measuresAtFirstSort(n, loading, measured) ? loading : measured;
  return { ...measured, combinedMinimumSize: (n) => contextOf(n).combinedMinimumSize(n) };
}

/** Whether the first sort gives `n` another width than the load, for a type that measures again only then. */
function measuresAtFirstSort(n: SolveNode, loading: SolveContext, measured: SolveContext): boolean {
  if (controlSolverRegistry.remeasureOf(n.node.type) !== 'afterAnotherWidth') return false;
  const loadedWidth = Math.max(loading.entered?.(n)?.rect().w ?? 0, loading.combinedMinimumSize(n).x);
  return measured.tentativeRect?.(n)?.w !== loadedWidth;
}

function askingAtFirst(askers: Askers, told: ToldMinimums, measured: SolveContext): ReadonlySet<Asker> {
  const sortedTwice = askers.all.filter((asker) => asker.sortsWhenReady);
  return new Set([...askingAgain(askers, told, measured), ...sortedTwice]);
}

/** The Containers that a child tells of another minimum size. A Container in one of them is asked too. */
function askingAgain({ all }: Askers, told: ToldMinimums, measured: SolveContext): ReadonlySet<Asker> {
  const asking = new Set<Asker>();
  for (const asker of all) {
    const news = asker.tellers.filter((n) => isNews(told, n, measured));
    for (const n of news) told.set(n.path, measured.combinedMinimumSize(n));
    if (news.length > 0 || (asker.parent && asking.has(asker.parent))) asking.add(asker);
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
