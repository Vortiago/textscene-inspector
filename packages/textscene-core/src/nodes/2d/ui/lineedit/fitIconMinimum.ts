/**
 * Portions ported from Godot Engine (MIT).
 * Copyright (c) 2014-present Godot Engine contributors.
 * Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 * See THIRD-PARTY-NOTICES.md.
 */
import { type Vector2, VECTOR2_ZERO, vector2Max } from '../../../../godot/math/vector';
import type { Rect2 } from '../../../../godot/math/rect2';
import { LineEditExpandMode } from '../../../../godot/scene/gui';
import { AutoTranslateMode } from '../../../../godot/scene/node';
import type { SolveContext } from '../../../../r3f/controls/native/solverRegistry';
import { controlProps, type SolveNode } from '../../../../r3f/controls/native/solveTree';
import { themeItemsOfType } from '../../../../r3f/controls/native/themeItems';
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
  const { x, y } = stretchedAxes(n);
  return x || y;
}

function stretchedAxes(n: SolveNode): { x: boolean; y: boolean } {
  const { anchorLeft = 0, anchorTop = 0, anchorRight = 0, anchorBottom = 0 } = controlProps(n);
  return { x: anchorLeft !== anchorRight, y: anchorTop !== anchorBottom };
}

/** The size the offsets of `n` give without a parent, and whether one of them is set. */
function offsetExtent(n: SolveNode): { size: Vector2; isSet: boolean } {
  const { offsetLeft = 0, offsetTop = 0, offsetRight = 0, offsetBottom = 0 } = controlProps(n);
  return {
    size: { x: offsetRight - offsetLeft, y: offsetBottom - offsetTop },
    isSet: [offsetLeft, offsetTop, offsetRight, offsetBottom].some((offset) => offset !== 0),
  };
}

/** The size that the anchors and offsets of `n` give in its parent. */
function anchoredExtent(n: SolveNode, loaded: Rect2 | undefined): Vector2 {
  const { size } = offsetExtent(n);
  if (!loaded) return size;
  const stretched = stretchedAxes(n);
  return { x: stretched.x ? loaded.w : size.x, y: stretched.y ? loaded.h : size.y };
}

/** `n` with the theme it holds until `THEME_CHANGED`, the project's: no setter notifies out of the tree. */
function withProjectTheme(n: SolveNode): SolveNode {
  const properties = {
    ...n.node.properties,
    themeTypeVariation: undefined,
    themeOverrideFontSizes: undefined,
  };
  const unthemed = { ...n, node: { ...n.node, properties }, themeChain: [], fontOverrides: {} };
  return { ...unthemed, ...themeItemsOfType(unthemed, n.node.type) };
}

/** Out of the tree only an offset gives a size, and the load sets the offsets before the icon. */
function sizeOutOfTree(untouched: SolveNode, minimumSizeAt: MinimumSizeAt): Vector2 {
  const { size, isSet } = offsetExtent(untouched);
  // `Control::set_offset` (`control.cpp:798-807`)
  if (!isSet) return VECTOR2_ZERO;
  const { customMinimumSize } = controlProps(untouched);
  const bare = {
    ...untouched,
    node: { ...untouched.node, properties: { customMinimumSize } },
    textureSlots: {},
  };
  return vector2Max(size, minimumSizeAt(bare, VECTOR2_ZERO));
}

/** `n` as each recompute of the load reads it: visibility, theme, translation, then POST_ENTER_TREE. */
function recomputesAtLoad(n: SolveNode, untouched: SolveNode): SolveNode[] {
  // `canvas_item.cpp:358`, `node.cpp:181`
  const isVisible = controlProps(n).visible !== false && n.parentVisibleInTree;
  const translates = Number(n.node.rawProperties.auto_translate_mode) !== AutoTranslateMode.DISABLED;
  return [...(isVisible ? [untouched] : []), n, ...(translates ? [n] : []), n];
}

/** The loaded minimum: each recompute reads the size the one before left, and no resize starts one. */
export function fittedIconMinimumSize(
  n: SolveNode,
  ctx: SolveContext,
  minimumSizeAt: MinimumSizeAt
): Vector2 {
  const loaded = ctx.loadedRect?.(n);
  if (!loaded && isStretched(n)) return minimumSizeAt({ ...n, textureSlots: {} }, VECTOR2_ZERO);

  const combinedMinimumSizeAt: MinimumSizeAt = (node, size) =>
    vector2Max(minimumSizeAt(node, size), controlProps(node).customMinimumSize ?? VECTOR2_ZERO);
  const extent = anchoredExtent(n, loaded);
  const untouched = withProjectTheme(n);
  let size = sizeOutOfTree(untouched, combinedMinimumSizeAt);
  let minimum = VECTOR2_ZERO;
  for (const node of recomputesAtLoad(n, untouched)) {
    minimum = combinedMinimumSizeAt(node, size);
    size = vector2Max(extent, minimum);
  }
  return minimum;
}
