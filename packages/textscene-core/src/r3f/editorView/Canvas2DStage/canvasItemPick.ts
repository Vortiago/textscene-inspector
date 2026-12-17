import type { TscnNode } from '../../../parser/types';
import type { Rect2 } from '../../../godot/math/rect2';
import { vector2Length, type Vector2 } from '../../../godot/math/vector';
import {
  affineInverseTransform2D,
  transform2DBasisXform,
  transform2DXform,
} from '../../../godot/math/transform2d';
import { EDITOR_POINT_GRAB_RADIUS } from '../../../godot/editors/editorSettings';
import type { LiveTree } from '../../liveSceneTree';
import { patchedNode, type PatchLookup } from '../../nodePatch';
import { node2dWorldTransform } from '../../node2dWorldTransform';
import { isCanvasItem } from '../../canvasItemClass';
import { isShownCanvasNode } from '../../canvasScopes';
import { isViewportBoundary } from '../../viewportRender/viewportBoundary';
import { nodeComponentRegistry } from '../../NodeComponentRegistry';
import { parentPathOf } from '../../../utils/nodePath';

/** What a pick reads beside the live tree, each by live path. */
export interface PickReads {
  /** The item's `_edit_get_rect`, undefined where `_edit_use_rect` is false. */
  editRectOf(path: string): Rect2 | undefined;
  /** The node the host selects for a hit, or null for none (`get_deepest_editable_node`). */
  editableOf(path: string): string | null;
}

/** A click on the 2D stage, in canvas pixels, at the stage's zoom. */
export interface CanvasItemClick {
  point: Vector2;
  zoom: number;
}

/** The item a click selects (canvas_item_editor_plugin.cpp:2527-2530), or null for none. */
export function canvasItemAt(
  tree: LiveTree,
  placed: PatchLookup,
  reads: PickReads,
  click: CanvasItemClick
): string | null {
  for (const hit of canvasItemsAt(tree, placed, reads, click)) {
    const selectable = selectableOf(tree, reads, hit);
    if (selectable) return selectable;
  }
  return null;
}

/** canvas_item_editor_plugin.cpp:635-683: the last child first, each subtree before its parent. */
function canvasItemsAt(tree: LiveTree, placed: PatchLookup, reads: PickReads, click: CanvasItemClick) {
  const hits = tree.fold<boolean, string[]>(false, ({ step, path }, isHidden, descend) => {
    const node = patchedNode(step.node, placed.get(path));
    // A SubViewport's items sit in a viewport of their own, which the stage does not pick into.
    if (isViewportBoundary(node.type)) return [];
    const isHere = isHidden || !isShownCanvasNode(node);
    const below = descend(isHere).reverse().flat();
    if (isHere || !isCanvasItem(node) || !isSelectedOnClick(tree, placed, reads, click, node, path)) {
      return below;
    }
    return [...below, path];
  });
  return hits.reverse().flat();
}

function isSelectedOnClick(
  tree: LiveTree,
  placed: PatchLookup,
  reads: PickReads,
  { point, zoom }: CanvasItemClick,
  node: TscnNode,
  path: string
): boolean {
  const global = node2dWorldTransform(tree.roots, tree.ctx, path, placed);
  if (!global) return false;
  const inverse = affineInverseTransform2D(global);
  const local = transform2DXform(inverse, point);
  const tolerance =
    vector2Length(transform2DBasisXform(inverse, { x: EDITOR_POINT_GRAB_RADIUS, y: 0 })) / zoom;
  const override = nodeComponentRegistry.selectsOnClickOf(node.type);
  if (override) return override(node, local, tolerance);
  const rect = reads.editRectOf(path);
  return rect ? hasPoint(rect, local) : vector2Length(local) < tolerance;
}

/** `Rect2::has_point` (rect2.h:206-223): the far edges are outside. */
function hasPoint(rect: Rect2, { x, y }: Vector2): boolean {
  return x >= rect.x && y >= rect.y && x < rect.x + rect.w && y < rect.y + rect.h;
}

/** canvas_item_editor_plugin.cpp:690-727: the editable node, then its outermost group, unless locked. */
function selectableOf(tree: LiveTree, reads: PickReads, hit: string): string | null {
  const editable = reads.editableOf(hit);
  if (!editable) return null;
  const selected = outermostGroupOf(tree, editable) ?? editable;
  const node = tree.at(selected)?.step.node;
  return node && !isLocked(node) ? selected : null;
}

function outermostGroupOf(tree: LiveTree, path: string): string | null {
  let group: string | null = null;
  for (let at: string | null = path; at; at = parentPathOf(at)) {
    const node = tree.at(at)?.step.node;
    if (node && isCanvasItem(node) && hasMeta(node, '_edit_group_')) group = at;
  }
  return group;
}

const hasMeta = (node: TscnNode, name: string) => `metadata/${name}` in node.rawProperties;

/** `_is_node_locked` (canvas_item_editor_plugin.cpp:270-272) reads the meta with a false default. */
export const isLocked = (node: TscnNode) => node.rawProperties['metadata/_edit_lock_'] === 'true';
