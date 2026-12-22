/**
 * The two steps a Window's content rect takes for the Controls it holds: size the largest, give each
 * the same rect.
 *
 * Portions ported from Godot Engine (MIT).
 * Copyright (c) 2014-present Godot Engine contributors.
 * Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 * See THIRD-PARTY-NOTICES.md.
 */

import type { Rect2 } from '../../../godot/math/rect2';
import type { Vector2 } from '../../../godot/math/vector';
import { isLaidOutChild, type SolveNode } from '../../../r3f/controls/native/solveTree';
import type { ContainerLayoutResult, SolveContext } from '../../../r3f/controls/native/solverRegistry';

/** The largest combined minimum on each axis among the children `parent` lays out (`popup.cpp:270-292`, `dialogs.cpp:281-300`). */
export function largestLaidOutChildMinimum(
  parent: SolveNode,
  ctx: Pick<SolveContext, 'combinedMinimumSize'>
): Vector2 {
  let x = 0;
  let y = 0;
  for (const child of parent.children) {
    if (!isLaidOutChild(parent, child)) continue;
    const childMin = ctx.combinedMinimumSize(child);
    x = Math.max(x, childMin.x);
    y = Math.max(y, childMin.y);
  }
  return { x, y };
}

/** Sets the position and size, and never the rotation (`popup.cpp:365-366`, `dialogs.cpp:257-258`). */
export function everyChildFills(
  children: readonly { node: SolveNode }[],
  rect: Rect2
): ContainerLayoutResult {
  return { rects: new Map(children.map(({ node }) => [node.path, rect])), resetsChildTransform: false };
}
