import type { SceneScope, TscnNode } from '../../../parser/types';
import { rect2HasPoint } from '../../../godot/math/rect2';
import { vector2Length, type Vector2 } from '../../../godot/math/vector';
import {
  affineInverseTransform2D,
  transform2DBasisXform,
  transform2DDeterminant,
  transform2DXform,
} from '../../../godot/math/transform2d';
import { EDITOR_POINT_GRAB_RADIUS } from '../../../godot/editors/editorSettings';
import type { LiveTree } from '../../liveSceneTree';
import { patchedNode, type PatchLookup } from '../../nodePatch';
import { isCanvasItem } from '../../canvasItemClass';
import { isShownCanvasNode } from '../../canvasScopes';
import { isViewportBoundary } from '../../viewportRender/viewportBoundary';
import { nodeComponentRegistry } from '../../NodeComponentRegistry';
import { parentPathOf } from '../../../utils/nodePath';
import { boolSlotValue } from '../../../godot/variant/variantBool';
import type { ResourceSnapshot } from '../../../resources/reading';
import { clickedItemOf } from '../../editRect/clickedItem';
import { stageTransformOf, viewportFrameOf, type StageReads } from './stageTransform';

/** What a pick reads beside the live tree, each by live path. */
export interface PickReads extends StageReads {
  /** The node the host selects for a hit, or null for none (`get_deepest_editable_node`). */
  editableOf(path: string): string | null;
  /** The resources the items name, for the hit tests that read them. */
  resources: ResourceSnapshot;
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
    if (isViewportBoundary(node.type) && !isClickInViewport(tree, placed, reads, click, path)) return [];
    const isHere = isHidden || !isShownCanvasNode(node);
    const below = descend(isHere).reverse().flat();
    if (
      isHere ||
      !isCanvasItem(node) ||
      !isSelectedOnClick(tree, placed, reads, click, step.scope, node, path)
    ) {
      return below;
    }
    return [...below, path];
  });
  return hits.reverse().flat();
}

/** canvas_item_editor_plugin.cpp:645-651: a viewport the stage shows, whose visible rect holds the click. */
function isClickInViewport(
  tree: LiveTree,
  placed: PatchLookup,
  reads: PickReads,
  { point }: CanvasItemClick,
  path: string
): boolean {
  const frame = viewportFrameOf(tree, placed, reads, path);
  if (!frame) return false;
  const local = transform2DXform(affineInverseTransform2D(frame.transform), point);
  return rect2HasPoint({ x: 0, y: 0, w: frame.visibleSize.x, h: frame.visibleSize.y }, local.x, local.y);
}

function isSelectedOnClick(
  tree: LiveTree,
  placed: PatchLookup,
  reads: PickReads,
  { point, zoom }: CanvasItemClick,
  scope: SceneScope,
  node: TscnNode,
  path: string
): boolean {
  const screen = stageTransformOf(tree, placed, reads, path);
  // Godot inverts a singular transform to NaN, which no test holds. The identity would place it at 0.
  if (!screen || transform2DDeterminant(screen) === 0) return false;
  const inverse = affineInverseTransform2D(screen);
  const local = transform2DXform(inverse, point);
  const tolerance =
    vector2Length(transform2DBasisXform(inverse, { x: EDITOR_POINT_GRAB_RADIUS, y: 0 })) / zoom;
  const rect = reads.editRectOf(path);
  const override = nodeComponentRegistry.selectsOnClickOf(node.type);
  if (override) {
    const item = clickedItemOf({ tree, placed, resources: reads.resources }, path, node, scope, rect);
    return override(item, local, tolerance);
  }
  return rect ? rect2HasPoint(rect, local.x, local.y) : vector2Length(local) < tolerance;
}

/** canvas_item_editor_plugin.cpp:690-727: the editable canvas item or its outermost group, if unlocked. */
function selectableOf(tree: LiveTree, reads: PickReads, hit: string): string | null {
  const editable = reads.editableOf(hit);
  if (!editable) return null;
  const selected = outermostGroupOf(tree, editable) ?? editable;
  const node = tree.at(selected)?.step.node;
  return node && isCanvasItem(node) && !isLocked(node) ? selected : null;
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
const isLocked = (node: TscnNode) => boolSlotValue(node.rawProperties['metadata/_edit_lock_']) === true;
