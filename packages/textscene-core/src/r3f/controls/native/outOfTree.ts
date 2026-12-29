import { perObject } from '@textscene/utils/perObject';
import type { Vector2 } from '../../../godot/math/vector';
import { ZERO_RECT } from '../../../godot/math/rect2';
import { CONTROL_DEFAULT_ANCHORS, GrowDirection, LAYOUT_MODE_POSITION } from '../../../godot/scene/control';
import { anchoredRect, appliedPreset } from '../controlAnchors';
import { withSharesOf } from './solveHandoff';
import { controlProps, type SolveNode } from './solveTree';
import { themeItemsOfType } from './themeItems';

/** The size the offsets of `n` give without a parent. */
export function offsetExtent(n: SolveNode): Vector2 {
  const { offsetLeft = 0, offsetTop = 0, offsetRight = 0, offsetBottom = 0 } = controlProps(n);
  const offsets: [number, number, number, number] = [offsetLeft, offsetTop, offsetRight, offsetBottom];
  const { w, h } = anchoredRect(CONTROL_DEFAULT_ANCHORS, offsets, ZERO_RECT);
  return { x: w, y: h };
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

/** Whether `n` and the project give each theme item of its type one value. */
function hasProjectTheme(n: SolveNode): boolean {
  const { themeTypeVariation, themeOverrideFontSizes } = controlProps(n);
  if (themeTypeVariation !== undefined || themeOverrideFontSizes !== undefined) return false;
  if (n.themeChain.length > 0 || Object.keys(n.fontOverrides).length > 0) return false;
  const items = themeItemsOfType(n, n.node.type);
  return THEME_ITEM_KINDS.every((kind) => hasSameItems(n[kind], items[kind]));
}

const THEME_ITEM_KINDS = ['styleBoxes', 'colors', 'constants', 'icons'] as const;

function hasSameItems(a: Readonly<Record<string, unknown>>, b: Readonly<Record<string, unknown>>): boolean {
  const names = Object.keys(a);
  return names.length === Object.keys(b).length && names.every((name) => a[name] === b[name]);
}

const NO_THEMES: SolveNode['themeChain'] = [];

/** @canonical A Control with the theme of the project, which it holds until `THEME_CHANGED` */
export const withProjectTheme = perObject((n: SolveNode): SolveNode => {
  if (hasProjectTheme(n)) return n;
  const properties = {
    ...n.node.properties,
    themeTypeVariation: undefined,
    themeOverrideFontSizes: undefined,
  };
  const unthemed = { ...n, node: { ...n.node, properties }, themeChain: NO_THEMES, fontOverrides: {} };
  return { ...unthemed, ...themeItemsOfType(unthemed, n.node.type) };
});

/** The resources that properties of a type name, before one of them is set. */
const NO_TYPE_RESOURCES = {
  textureSize: null,
  textureSlots: {},
  labelSettings: null,
  labelSettingsFont: null,
};

/** @canonical A Control as its layout properties measure it, before the properties of its type and its children */
export function atFirstMeasure(n: SolveNode): SolveNode {
  const { customMinimumSize, visible, topLevel } = controlProps(n);
  const properties = { name: n.node.name, customMinimumSize, visible, topLevel };
  return { ...n, ...NO_TYPE_RESOURCES, node: { ...n.node, properties, children: [] }, children: [] };
}

/** `n` as a parent that enters the tree measures it: the parent enters before its children do. */
export const outOfTree = perObject((n: SolveNode): SolveNode => {
  if (n.isOutOfTree) return n;
  const themed = withProjectTheme(n);
  const waiting: SolveNode = { ...themed, parentVisibleInTree: false, isOutOfTree: true };
  // `control.cpp:1678`
  if (isMeasuredOutOfTree(n)) return atFirstMeasure(waiting);
  return withSharesOf(themed, { ...waiting, children: n.children.map(outOfTree) });
});
