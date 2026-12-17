import type { Rect2 } from '../../../godot/math/rect2';
import type { Vector2 } from '../../../godot/math/vector';
import {
  transform2DGetRotation,
  transform2DOrigin,
  transform2DXform,
  type Transform2DColumns,
} from '../../../godot/math/transform2d';
import type { TscnNode } from '../../../parser/types';
import type { LiveTree } from '../../liveSceneTree';
import { patchedNode, type PatchLookup } from '../../nodePatch';
import { isCanvasItem } from '../../canvasItemClass';
import { isVisibleInTree, stageTransformOf, type StageReads } from './stageTransform';

/** What `_draw_selection` draws for one item (canvas_item_editor_plugin.cpp:3790-3823), in canvas pixels. */
export type SelectionMarker2D =
  | { kind: 'box'; corners: readonly Vector2[]; isLocked: boolean }
  | { kind: 'position'; origin: Vector2; angle: number };

/** The marker of the item at `path`, or null for a hidden or non-canvas item, or one off the stage. */
export function selectionMarkerOf(
  tree: LiveTree,
  placed: PatchLookup,
  reads: StageReads,
  path: string
): SelectionMarker2D | null {
  const step = tree.at(path)?.step;
  const node = step && patchedNode(step.node, placed.get(path));
  if (!node || !isCanvasItem(node) || !isVisibleInTree(tree, placed, path)) return null;
  const global = stageTransformOf(tree, placed, reads, path);
  if (!global) return null;
  const rect = reads.editRectOf(path);
  if (rect) return { kind: 'box', corners: cornersOf(global, rect), isLocked: hasLockMeta(node) };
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

/** `_draw_selection` greys any item with the meta, `false` included (canvas_item_editor_plugin.cpp:3788). */
const hasLockMeta = (node: TscnNode) => 'metadata/_edit_lock_' in node.rawProperties;

function cornersOf(global: Transform2DColumns, { x, y, w, h }: Rect2): Vector2[] {
  return [
    { x, y },
    { x: x + w, y },
    { x: x + w, y: y + h },
    { x, y: y + h },
  ].map((corner) => transform2DXform(global, corner));
}
