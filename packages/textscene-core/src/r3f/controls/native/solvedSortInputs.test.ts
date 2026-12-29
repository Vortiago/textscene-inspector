import { describe, expect, it } from 'vitest';
import '../index';
import { createSolveContext, solveControlTree } from './controlRectSolver';
import { nativeTheme } from './nativeTheme';
import { backPieceId, backPiecesOf } from './solvedSortInputs';
import { controlNode, linkedTree, solveNode, withThemeItems } from './testing/solveNode';

const V_SCROLL = backPieceId('Root/Scroll', '_v_scroll');

/** The back pieces of a ScrollContainer 300.4 px wide whose content is too tall for it. */
function piecesOf(controls: boolean, { isSorting = true, transforms2D = false } = {}) {
  const content = withThemeItems({
    ...solveNode(),
    path: 'Scroll/Content',
    node: controlNode('Content', 'Control', { customMinimumSize: { x: 100, y: 500 } }),
  });
  const properties = { offsetRight: 300.4, offsetBottom: 200, ySortEnabled: isSorting };
  const scroll = withThemeItems({
    ...solveNode(),
    path: 'Scroll',
    node: controlNode('Scroll', 'ScrollContainer', properties),
    children: [content],
  });
  const tree = [linkedTree(scroll)];
  const viewport = { x: 0, y: 0, w: 1152, h: 648 };
  const solved = solveControlTree(tree, viewport, createSolveContext(nativeTheme(1), null));
  return backPiecesOf(tree, solved, { controls, transforms2D }, 'Root').get('Root/Scroll');
}

describe('backPiecesOf', () => {
  it('sorts a scroll bar on the whole pixel its item draws at (control.cpp:731-734)', () => {
    expect(piecesOf(true)).toEqual([
      { id: V_SCROLL, origin: { x: 292, y: 0 }, size: 1, followsChildren: true },
    ]);
  });

  it('sorts it on its own position in a project that does not snap its Controls', () => {
    expect(piecesOf(false)?.[0]?.origin.x).toBeCloseTo(292.4, 4);
  });

  it('sorts it on a whole pixel where the viewport snaps 2D transforms (renderer_canvas_cull.cpp:126-130)', () => {
    expect(piecesOf(false, { transforms2D: true })?.[0]?.origin.x).toBe(292);
  });

  it('gives no piece of a container that does not sort', () => {
    expect(piecesOf(true, { isSorting: false })).toBeUndefined();
  });
});
