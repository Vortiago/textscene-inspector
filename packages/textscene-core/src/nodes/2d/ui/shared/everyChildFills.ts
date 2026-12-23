/**
 * Portions ported from Godot Engine (MIT).
 * Copyright (c) 2014-present Godot Engine contributors.
 * Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 * See THIRD-PARTY-NOTICES.md.
 */

import type { Rect2 } from '../../../../godot/math/rect2';
import type { SolveNode } from '../../../../r3f/controls/native/solveTree';
import type { ContainerLayoutResult } from '../../../../r3f/controls/native/solverRegistry';

/** @canonical Give each child the same rect, and leave its rotation and scale */
export function everyChildFills(
  children: readonly { node: SolveNode }[],
  rect: Rect2
): ContainerLayoutResult {
  // popup.cpp:365-366, dialogs.cpp:257-258
  return { rects: new Map(children.map(({ node }) => [node.path, rect])), resetsChildTransform: false };
}
