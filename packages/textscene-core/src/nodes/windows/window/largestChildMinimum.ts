/**
 * Portions ported from Godot Engine (MIT).
 * Copyright (c) 2014-present Godot Engine contributors.
 * Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 * See THIRD-PARTY-NOTICES.md.
 */

import type { Vector2 } from '../../../godot/math/vector';
import { isLaidOutChild, type SolveNode } from '../../../r3f/controls/native/solveTree';
import type { SolveContext } from '../../../r3f/controls/native/solverRegistry';

/** `popup.cpp:270-292`, `dialogs.cpp:281-300` */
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
