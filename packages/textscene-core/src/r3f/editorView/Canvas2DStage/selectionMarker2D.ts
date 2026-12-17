import type { Rect2 } from '../../../godot/math/rect2';
import type { Vector2 } from '../../../godot/math/vector';
import {
  transform2DGetRotation,
  transform2DOrigin,
  transform2DXform,
  type Transform2DColumns,
} from '../../../godot/math/transform2d';
import type { LiveTree } from '../../liveSceneTree';
import { patchedNode, type PatchLookup } from '../../nodePatch';
import { node2dWorldTransform } from '../../node2dWorldTransform';
import { isCanvasItem } from '../../canvasItemClass';
import { isShownCanvasNode } from '../../canvasScopes';
import { isViewportBoundary } from '../../viewportRender/viewportBoundary';
import { parentPathOf } from '../../../utils/nodePath';
import { isLocked } from './canvasItemPick';

/** What `_draw_selection` draws for one item (canvas_item_editor_plugin.cpp:3790-3823), in canvas pixels. */
export type SelectionMarker2D =
  | { kind: 'box'; corners: readonly Vector2[]; isLocked: boolean }
  | { kind: 'position'; origin: Vector2; angle: number };

/** The marker of the item at `path`, or null for a hidden item, a non-canvas node or one in a SubViewport. */
export function selectionMarkerOf(
  tree: LiveTree,
  placed: PatchLookup,
  editRectOf: (path: string) => Rect2 | undefined,
  path: string
): SelectionMarker2D | null {
  const node = tree.at(path)?.step.node;
  if (!node || !isCanvasItem(node) || isInSubViewport(tree, path) || !isVisibleInTree(tree, placed, path)) {
    return null;
  }
  const global = node2dWorldTransform(tree.roots, tree.ctx, path, placed);
  if (!global) return null;
  const rect = editRectOf(path);
  if (rect) return { kind: 'box', corners: cornersOf(global, rect), isLocked: isLocked(node) };
  // The icon turns with the item and keeps its own size: `use_local_space` is on (.h:247).
  return { kind: 'position', origin: transform2DOrigin(global), angle: transform2DGetRotation(global) };
}

/** Whether two markers draw the same, compared field by field so a frame's check allocates nothing. */
export function sameMarker(a: SelectionMarker2D | null, b: SelectionMarker2D | null): boolean {
  if (a === null || b === null || a.kind !== b.kind) return a === b;
  if (a.kind === 'position' && b.kind === 'position') {
    return a.angle === b.angle && a.origin.x === b.origin.x && a.origin.y === b.origin.y;
  }
  if (a.kind !== 'box' || b.kind !== 'box' || a.isLocked !== b.isLocked) return false;
  for (let i = 0; i < a.corners.length; i++) {
    if (a.corners[i]!.x !== b.corners[i]!.x || a.corners[i]!.y !== b.corners[i]!.y) return false;
  }
  return true;
}

function isInSubViewport(tree: LiveTree, path: string): boolean {
  for (let at = parentPathOf(path); at; at = parentPathOf(at)) {
    const node = tree.at(at)?.step.node;
    if (node && isViewportBoundary(node.type)) return true;
  }
  return false;
}

function isVisibleInTree(tree: LiveTree, placed: PatchLookup, path: string): boolean {
  for (let at: string | null = path; at; at = parentPathOf(at)) {
    const node = tree.at(at)?.step.node;
    if (node && !isShownCanvasNode(patchedNode(node, placed.get(at)))) return false;
  }
  return true;
}

function cornersOf(global: Transform2DColumns, { x, y, w, h }: Rect2): Vector2[] {
  return [
    { x, y },
    { x: x + w, y },
    { x: x + w, y: y + h },
    { x, y: y + h },
  ].map((corner) => transform2DXform(global, corner));
}
