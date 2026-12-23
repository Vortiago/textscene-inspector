import { describe, expect, it } from 'vitest';
import type { SolveNode } from '../../../../r3f/controls/native/solveTree';
import { controlNode, solveNode } from '../../../../r3f/controls/native/testing/solveNode';
import { everyChildFills } from './everyChildFills';

const child = (path: string): { node: SolveNode } => ({
  node: { ...solveNode(), path, node: controlNode(path, 'Control') },
});
const RECT = { x: 1, y: 2, w: 3, h: 4 };

describe('everyChildFills', () => {
  it('gives each child the same rect, by path', () => {
    const { rects } = everyChildFills([child('Win/A'), child('Win/B')], RECT);
    expect([...rects]).toEqual([
      ['Win/A', RECT],
      ['Win/B', RECT],
    ]);
  });

  it('leaves the rotation and scale of a child, which no sort resets', () => {
    expect(everyChildFills([child('Win/A')], RECT).resetsChildTransform).toBe(false);
  });

  it('gives an empty map for no children', () => {
    expect(everyChildFills([], RECT).rects.size).toBe(0);
  });
});
