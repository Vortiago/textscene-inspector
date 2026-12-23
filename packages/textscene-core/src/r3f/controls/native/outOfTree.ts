import { perObject } from '@textscene/utils/perObject';
import type { Vector2 } from '../../../godot/math/vector';
import { GrowDirection, LAYOUT_MODE_POSITION } from '../../../godot/scene/control';
import { appliedPreset } from '../controlAnchors';
import { controlProps, type SolveNode } from './solveTree';
import { themeItemsOfType } from './themeItems';

/** The size the offsets of `n` give without a parent. */
export function offsetExtent(n: SolveNode): Vector2 {
  const { offsetLeft = 0, offsetTop = 0, offsetRight = 0, offsetBottom = 0 } = controlProps(n);
  return { x: offsetRight - offsetLeft, y: offsetBottom - offsetTop };
}

/** Whether a layout property of `n` runs `_size_changed` out of the tree, which caches its minimum size. */
export function isMeasuredOutOfTree(n: SolveNode): boolean {
  const p = controlProps(n);
  // `control.cpp:806`
  if ([p.offsetLeft, p.offsetTop, p.offsetRight, p.offsetBottom].some(Boolean)) return true;
  // `control.cpp:847`, `control.cpp:864`
  if (
    [p.growHorizontal, p.growVertical].some(
      (grow) => (grow ?? GrowDirection.GROW_DIRECTION_END) !== GrowDirection.GROW_DIRECTION_END
    )
  )
    return true;
  // `control.cpp:927`, `control.cpp:1364`
  return p.layoutMode === LAYOUT_MODE_POSITION || appliedPreset(p) !== undefined;
}

/** @canonical A Control with the theme of the project, which it holds until `THEME_CHANGED` */
export function withProjectTheme(n: SolveNode): SolveNode {
  const properties = {
    ...n.node.properties,
    themeTypeVariation: undefined,
    themeOverrideFontSizes: undefined,
  };
  const unthemed = { ...n, node: { ...n.node, properties }, themeChain: [], fontOverrides: {} };
  return { ...unthemed, ...themeItemsOfType(unthemed, n.node.type) };
}

/** @canonical A Control as its layout properties measure it, before the properties of its type and its children */
export function atFirstMeasure(n: SolveNode): SolveNode {
  const { customMinimumSize, visible, topLevel } = controlProps(n);
  const properties = { name: n.node.name, customMinimumSize, visible, topLevel };
  return { ...n, node: { ...n.node, properties, children: [] }, textureSlots: {}, children: [] };
}

/** `n` as a parent that enters the tree measures it: the parent enters before its children do. */
export const outOfTree = perObject((n: SolveNode): SolveNode => {
  if (n.isOutOfTree) return n;
  const waiting: SolveNode = { ...withProjectTheme(n), parentVisibleInTree: false, isOutOfTree: true };
  // `control.cpp:1678`
  if (isMeasuredOutOfTree(n)) return atFirstMeasure(waiting);
  return { ...waiting, children: n.children.map(outOfTree) };
});
