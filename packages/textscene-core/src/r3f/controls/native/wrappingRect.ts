import type { Rect2 } from '../../../godot/math/rect2';
import type { SolveContext } from './solverRegistry';
import type { SolveNode } from './solveTree';

/** @canonical The rect a text Control wraps in: the one it enters the tree with, until a pass solves it */
export function wrappingRect(n: SolveNode, ctx: SolveContext): Rect2 | undefined {
  return ctx.tentativeRect?.(n) ?? ctx.entered?.(n)?.rect();
}
