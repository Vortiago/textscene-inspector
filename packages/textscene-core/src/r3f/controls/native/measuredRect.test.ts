import { describe, expect, it } from 'vitest';
import type { Rect2 } from '../../../godot/math/rect2';
import { createSolveContext } from './controlRectSolver';
import { nativeTheme } from './nativeTheme';
import type { SolveContext } from './solverRegistry';
import { controlNode, solveNode } from './testing/solveNode';
import { measuredRect } from './measuredRect';

const ENTERED = { x: 0, y: 0, w: 1, h: 20 };
const SOLVED = { x: 5, y: 6, w: 90, h: 40 };
const LABEL = { ...solveNode(), path: 'Text', node: controlNode('Text', 'Label', {}) };

const contextOf = (earlier: Pick<SolveContext, 'tentativeRect' | 'entered'>) =>
  createSolveContext(nativeTheme(1), null, earlier);
const enteredWith = (rect: Rect2) => () => ({ extent: () => ({ x: 0, y: 0 }), rect: () => rect });

describe('the rect a Control measures its minimum size at', () => {
  it('is the solved one once a pass has solved it', () => {
    const ctx = contextOf({ tentativeRect: () => SOLVED, entered: enteredWith(ENTERED) });
    expect(measuredRect(LABEL, ctx)).toEqual(SOLVED);
  });

  it('is the one it enters the tree with before a pass has solved it', () => {
    expect(measuredRect(LABEL, contextOf({ entered: enteredWith(ENTERED) }))).toEqual(ENTERED);
  });

  it('is absent for a Control that no solve enters into a tree', () => {
    expect(measuredRect(LABEL, contextOf({}))).toBeUndefined();
    expect(measuredRect(LABEL, contextOf({ entered: () => undefined }))).toBeUndefined();
  });
});
