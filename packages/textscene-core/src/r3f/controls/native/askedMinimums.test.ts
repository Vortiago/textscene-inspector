import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Vector2 } from '../../../godot/math/vector';
import { askedMinimums } from './askedMinimums';
import { createSolveContext } from './controlRectSolver';
import { nativeTheme } from './nativeTheme';
import { controlSolverRegistry, type SolveContext } from './solverRegistry';
import type { SolveNode } from './solveTree';
import { controlNode, solveNode } from './testing/solveNode';

const SMALL = { x: 10, y: 10 };
const LARGE = { x: 10, y: 90 };

const nodeOf = (path: string, type: string, children: SolveNode[] = []): SolveNode => ({
  ...solveNode(),
  path,
  node: controlNode(path, type, {}),
  children,
});

/** A context that gives each path of `sizes` its minimum size and any other `SMALL`, at rects of `width`. */
const contextOf = (sizes: Record<string, Vector2>, width = 10): SolveContext => ({
  ...createSolveContext(nativeTheme(1)),
  combinedMinimumSize: ({ path }) => sizes[path] ?? SMALL,
  tentativeRect: () => ({ x: 0, y: 0, w: width, h: 0 }),
});

/** The minimum size of `asked` in the last of `passes`, after a load that gives each Control `SMALL`. */
function minimumAfter(roots: SolveNode[], asked: SolveNode, passes: SolveContext[]): Vector2 {
  const minimums = askedMinimums(roots, contextOf({}));
  return passes.map((pass) => minimums.next(pass).combinedMinimumSize(asked)).at(-1)!;
}

beforeEach(() => {
  for (const type of ['Row', 'Scroll']) controlSolverRegistry.registerContainerLayout(type, () => new Map());
  controlSolverRegistry.registerRemeasure('Scroll', 'afterAnotherWidth');
  controlSolverRegistry.registerRemeasure('Silent', 'whenAsked');
});
afterEach(() => controlSolverRegistry.clear());

describe('the minimum sizes that the Containers of a pass hold', () => {
  const silent = nodeOf('silent', 'Silent');
  const text = nodeOf('text', 'Text');
  const row = [nodeOf('row', 'Row', [silent, text])];

  it('are new in the first pass after the load', () => {
    expect(minimumAfter(row, silent, [contextOf({ silent: LARGE })])).toEqual(LARGE);
  });

  it('stay in the first pass where no child has one to tell of', () => {
    const shrunk = contextOf({ silent: LARGE, text: { x: 0, y: 0 } });
    expect(minimumAfter(row, silent, [shrunk])).toEqual(SMALL);
  });

  it('are new in the first pass for a Container that sorts when it is ready', () => {
    controlSolverRegistry.registerSortsWhenReady('Row');
    const shrunk = contextOf({ silent: LARGE, text: { x: 0, y: 0 } });
    expect(minimumAfter(row, silent, [shrunk])).toEqual(LARGE);
  });

  it('stay where no child tells of another one', () => {
    expect(minimumAfter(row, silent, [contextOf({}), contextOf({ silent: LARGE })])).toEqual(SMALL);
  });

  it('are new for each child where one tells of another one', () => {
    const told = contextOf({ silent: LARGE, text: LARGE });
    expect(minimumAfter(row, silent, [contextOf({}), told])).toEqual(LARGE);
  });

  it('are new in a Container whose own Container asks again', () => {
    const roots = [nodeOf('outer', 'Row', [text, nodeOf('row', 'Row', [silent])])];
    const told = contextOf({ silent: LARGE, text: LARGE });
    expect(minimumAfter(roots, silent, [contextOf({}), told])).toEqual(LARGE);
  });

  it('are new for a Control in no Container', () => {
    expect(minimumAfter([silent], silent, [contextOf({}), contextOf({ silent: LARGE })])).toEqual(LARGE);
  });

  it('stay beside a hidden child, which tells of none', () => {
    const hidden = { ...text, parentVisibleInTree: false };
    const passes = [contextOf({}), contextOf({ silent: LARGE, text: LARGE })];
    expect(minimumAfter([nodeOf('row', 'Row', [silent, hidden])], silent, passes)).toEqual(SMALL);
  });
});

describe('a Container in another one', () => {
  const silent = nodeOf('silent', 'Silent');
  const scroll = nodeOf('scroll', 'Scroll');

  it('tells of the minimum size of the first sort after the second one', () => {
    const roots = [nodeOf('outer', 'Row', [silent, nodeOf('row', 'Row')])];
    const grown = contextOf({ row: LARGE });
    expect(minimumAfter(roots, silent, [grown, contextOf({ row: LARGE, silent: LARGE })])).toEqual(LARGE);
  });

  it('has news until a pass gives its own Container the size of the first sort', () => {
    const minimums = askedMinimums([nodeOf('outer', 'Row', [nodeOf('row', 'Row')])], contextOf({}));
    const grown = contextOf({ row: LARGE });
    const hasNewsAfterEach = [grown, grown].map((pass) => {
      minimums.next(pass);
      return minimums.hasNews();
    });
    expect(hasNewsAfterEach).toEqual([true, false]);
  });

  it('tells of none that it has told before', () => {
    const roots = [nodeOf('outer', 'Row', [scroll])];
    expect(minimumAfter(roots, scroll, [contextOf({ scroll: LARGE }), contextOf({})])).toEqual(LARGE);
  });

  it('has told of the one that another width gives it in the first sort', () => {
    const roots = [nodeOf('outer', 'Row', [scroll])];
    const widened = contextOf({ scroll: LARGE }, 50);
    expect(minimumAfter(roots, scroll, [widened, contextOf({}, 50)])).toEqual(SMALL);
  });
});
