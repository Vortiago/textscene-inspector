import { describe, expect, it } from 'vitest';
import './index.r3f';
import '../hboxcontainer/index.r3f';
import { createSolveContext, solveControlTree } from '../../../../r3f/controls/native/controlRectSolver';
import { nativeTheme } from '../../../../r3f/controls/native/nativeTheme';
import type { SolveNode } from '../../../../r3f/controls/native/solveTree';
import { controlNode, solveNode, withThemeItems } from '../../../../r3f/controls/native/testing/solveNode';

const VIEWPORT = { x: 0, y: 0, w: 1152, h: 648 };

function control(path: string, type: string, properties: object, children: SolveNode[] = []): SolveNode {
  const node = controlNode(path, type, properties);
  return withThemeItems({ ...solveNode(), path, node, children });
}

const content = (path: string) => control(path, 'Control', { customMinimumSize: { x: 80, y: 300 } });

const solvedRects = (root: SolveNode) => {
  const solved = solveControlTree([root], VIEWPORT, createSolveContext(nativeTheme(1)));
  return (path: string) => solved.get(path)?.rect;
};

describe('a ScrollContainer with horizontal scrolling off, beside its AUTO vertical bar', () => {
  it('grows by the bar', () => {
    const scroll = { horizontalScrollMode: 0, offsetRight: 10, offsetBottom: 110 };
    const rectOf = solvedRects(control('Scroll', 'ScrollContainer', scroll, [content('Scroll/Content')]));
    expect(rectOf('Scroll')).toEqual({ x: 0, y: 0, w: 88, h: 110 });
    expect(rectOf('Scroll/Content')).toEqual({ x: 0, y: 0, w: 80, h: 300 });
  });

  it('moves the next Control of an HBoxContainer', () => {
    const rectOf = solvedRects(
      control('Box', 'HBoxContainer', { offsetRight: 10, offsetBottom: 110 }, [
        control('Box/Scroll', 'ScrollContainer', { horizontalScrollMode: 0 }, [
          content('Box/Scroll/Content'),
        ]),
        control('Box/After', 'Control', { customMinimumSize: { x: 20, y: 20 } }),
      ])
    );
    expect(rectOf('Box')).toEqual({ x: 0, y: 0, w: 112, h: 110 });
    expect(rectOf('Box/After')).toEqual({ x: 92, y: 0, w: 20, h: 110 });
  });
});
