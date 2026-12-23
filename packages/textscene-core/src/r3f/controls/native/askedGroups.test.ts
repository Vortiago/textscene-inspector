import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Vector2 } from '../../../godot/math/vector';
import { askedGroups, withUnaskedMinimums } from './askedGroups';
import { createSolveContext } from './controlRectSolver';
import { nativeTheme } from './nativeTheme';
import { controlSolverRegistry, type SolveContext } from './solverRegistry';
import type { SolveNode } from './solveTree';
import { controlNode, solveNode } from './testing/solveNode';

const THEME = nativeTheme(1);
const SMALL = { x: 10, y: 10 };
const LARGE = { x: 10, y: 90 };

const nodeOf = (path: string, type: string, children: SolveNode[] = []): SolveNode => ({
  ...solveNode(),
  path,
  node: controlNode(path, type, {}),
  children,
});

/** A context that gives each path of `sizes` its minimum size, and any other `SMALL`. */
const contextOf = (sizes: Record<string, Vector2>): SolveContext => ({
  ...createSolveContext(THEME),
  combinedMinimumSize: ({ path }) => sizes[path] ?? SMALL,
});

beforeEach(() => {
  controlSolverRegistry.registerContainerLayout('Row', () => new Map());
  for (const type of ['Waiting', 'Text', 'Late']) controlSolverRegistry.registerSizeDependentMinimum(type);
  controlSolverRegistry.registerRemeasure('Waiting', 'whenAsked');
  controlSolverRegistry.registerRemeasure('Text', 'immediately');
});
afterEach(() => controlSolverRegistry.clear());

describe('the groups that ask a Control for its minimum size', () => {
  it('hold each Control below the same Containers', () => {
    const inner = nodeOf('inner', 'Row', [nodeOf('text', 'Text')]);
    const groups = askedGroups([nodeOf('row', 'Row', [nodeOf('waiting', 'Waiting'), inner])], THEME);
    expect([...groups.keys()].sort()).toEqual(['inner', 'row', 'text', 'waiting']);
    expect(new Set(groups.values()).size).toBe(1);
  });

  it('end at a Control that is no Container, which asks no child', () => {
    const panel = nodeOf('panel', 'Panel', [nodeOf('text', 'Text')]);
    const groups = askedGroups([nodeOf('row', 'Row', [nodeOf('waiting', 'Waiting'), panel])], THEME);
    expect(groups.has('panel')).toBe(true);
    expect(groups.has('text')).toBe(false);
  });

  it('are none where each member measures again by itself', () => {
    expect(askedGroups([nodeOf('row', 'Row', [nodeOf('text', 'Text')])], THEME).size).toBe(0);
  });
});

describe('the minimum sizes of a pass', () => {
  const rowOf = (type: string) =>
    askedGroups([nodeOf('row', 'Row', [nodeOf('waiting', 'Waiting'), nodeOf('text', type)])], THEME);
  const waiting = nodeOf('waiting', 'Waiting');
  const last = contextOf({ waiting: SMALL });
  const next = contextOf({ waiting: LARGE });

  it('stay for a Control that nothing asks again', () => {
    expect(withUnaskedMinimums(rowOf('Text'), 3, last, next).combinedMinimumSize(waiting)).toEqual(SMALL);
  });

  it('are new where another member of its group has another minimum size', () => {
    const measured = contextOf({ waiting: LARGE, text: LARGE });
    expect(withUnaskedMinimums(rowOf('Text'), 3, last, measured)).toBe(measured);
  });

  it('are new in the passes of the load, one more beside a Control that measures late', () => {
    expect(withUnaskedMinimums(rowOf('Text'), 2, last, next)).toBe(next);
    expect(withUnaskedMinimums(rowOf('Late'), 3, last, next)).toBe(next);
    expect(withUnaskedMinimums(rowOf('Late'), 4, last, next).combinedMinimumSize(waiting)).toEqual(SMALL);
  });

  it('are new for a Control outside the group', () => {
    const held = withUnaskedMinimums(rowOf('Text'), 3, last, contextOf({ waiting: LARGE, other: LARGE }));
    expect(held.combinedMinimumSize(nodeOf('other', 'Text'))).toEqual(LARGE);
  });
});
