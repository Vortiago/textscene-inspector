import { describe, expect, it } from 'vitest';
import type { Rect2 } from '../../../godot/math/rect2';
import type { SolvedControl } from './controlRectSolver';
import { tentativeRects } from './tentativeRects';
import { controlNode, solveNode } from './testing/solveNode';

const RECT = { x: 1, y: 2, w: 100, h: 40 };
const BOX = { ...solveNode(), path: 'Box', node: controlNode('Box', 'Control', {}) };

const solvedAt = (rect: Rect2, path = 'Box'): ReadonlyMap<string, SolvedControl> =>
  new Map([[path, { rect, minSize: { x: 0, y: 0 } }]]);

describe('the rects of a solve pass, as the next pass reads them', () => {
  it('are the solved ones, and absent for a Control the pass missed', () => {
    expect(tentativeRects(solvedAt(RECT)).rectOf(BOX)).toEqual(RECT);
    expect(tentativeRects(solvedAt(RECT, 'Other')).rectOf(BOX)).toBeUndefined();
  });

  it('hold while only a side that nothing read moves', () => {
    const rects = tentativeRects(solvedAt(RECT));
    expect(rects.rectOf(BOX)?.w).toBe(100);
    expect(rects.holdIn(solvedAt({ ...RECT, h: 300 }))).toBe(true);
    expect(rects.holdIn(solvedAt({ ...RECT, w: 92 }))).toBe(false);
  });

  it('hold for a move too small for a resize in Godot', () => {
    const rects = tentativeRects(solvedAt(RECT));
    expect(rects.rectOf(BOX)?.w).toBe(100);
    expect(rects.holdIn(solvedAt({ ...RECT, w: 100.0005 }))).toBe(true);
    expect(rects.holdIn(solvedAt({ ...RECT, w: 100.01 }))).toBe(false);
  });

  it('do not hold in a pass that lost the Control', () => {
    const rects = tentativeRects(solvedAt(RECT));
    expect(rects.rectOf(BOX)?.h).toBe(40);
    expect(rects.holdIn(new Map())).toBe(false);
  });
});
