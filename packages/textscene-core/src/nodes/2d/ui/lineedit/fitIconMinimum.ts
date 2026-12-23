/**
 * Portions ported from Godot Engine (MIT).
 * Copyright (c) 2014-present Godot Engine contributors.
 * Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 * See THIRD-PARTY-NOTICES.md.
 */
import { type Vector2, VECTOR2_ZERO, vector2Max } from '../../../../godot/math/vector';
import { LineEditExpandMode } from '../../../../godot/scene/gui';
import { AutoTranslateMode } from '../../../../godot/scene/node';
import type { SolveContext } from '../../../../r3f/controls/native/solverRegistry';
import { controlProps, isVisibleInTree, type SolveNode } from '../../../../r3f/controls/native/solveTree';
import {
  atFirstMeasure,
  isMeasuredOutOfTree,
  offsetExtent,
  withProjectTheme,
} from '../../../../r3f/controls/native/outOfTree';
import type { LineEditProperties } from './types';

/** `LineEdit::get_minimum_size()` of `n` while `get_size()` is `size`. */
type MinimumSizeAt = (n: SolveNode, size: Vector2) => Vector2;

/** Whether the minimum size of `n` holds an icon that takes its size from the LineEdit. */
export function hasFittedIcon(n: SolveNode): boolean {
  const { iconExpandMode, clearButtonEnabled } = n.node.properties as LineEditProperties;
  if (iconExpandMode !== LineEditExpandMode.EXPAND_MODE_FIT_TO_LINE_EDIT) return false;
  return clearButtonEnabled === true || Boolean(n.textureSlots.right_icon);
}

/** Whether the minimum size of `n` needs the size its anchors give, which the first solve pass finds. */
export function readsStretchedSize(n: SolveNode): boolean {
  return hasFittedIcon(n) && isStretched(n);
}

function isStretched(n: SolveNode): boolean {
  const { anchorLeft = 0, anchorTop = 0, anchorRight = 0, anchorBottom = 0 } = controlProps(n);
  return anchorLeft !== anchorRight || anchorTop !== anchorBottom;
}

/** The size of `n` as it enters the tree: the load sets the layout properties before the icon. */
function sizeOutOfTree(untouched: SolveNode, minimumSizeAt: MinimumSizeAt): Vector2 {
  if (!isMeasuredOutOfTree(untouched)) return VECTOR2_ZERO;
  return vector2Max(offsetExtent(untouched), minimumSizeAt(atFirstMeasure(untouched), VECTOR2_ZERO));
}

/** `n` as each recompute of the load reads it: visibility, theme, translation, then POST_ENTER_TREE. */
function recomputesAtLoad(n: SolveNode, untouched: SolveNode): SolveNode[] {
  // `canvas_item.cpp:358`, `node.cpp:181`
  const translates = Number(n.node.rawProperties.auto_translate_mode) !== AutoTranslateMode.DISABLED;
  return [...(isVisibleInTree(n) ? [untouched] : []), n, ...(translates ? [n] : []), n];
}

/** The loaded minimum: each recompute reads the size the one before left, and no resize starts one. */
export function fittedIconMinimumSize(
  n: SolveNode,
  ctx: SolveContext,
  minimumSizeAt: MinimumSizeAt
): Vector2 {
  if (n.isOutOfTree) return minimumSizeAt(n, VECTOR2_ZERO);
  const extent = isStretched(n) ? ctx.entered?.(n)?.extent() : offsetExtent(n);
  if (!extent) return minimumSizeAt({ ...n, textureSlots: {} }, VECTOR2_ZERO);

  const combinedMinimumSizeAt: MinimumSizeAt = (node, size) =>
    vector2Max(minimumSizeAt(node, size), controlProps(node).customMinimumSize ?? VECTOR2_ZERO);
  const untouched = withProjectTheme(n);
  let size = sizeOutOfTree(untouched, combinedMinimumSizeAt);
  let minimum = VECTOR2_ZERO;
  for (const node of recomputesAtLoad(n, untouched)) {
    minimum = combinedMinimumSizeAt(node, size);
    size = vector2Max(extent, minimum);
  }
  return minimum;
}
