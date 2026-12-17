import type { Rect2 } from '../../../godot/math/rect2';
import type { TscnNode } from '../../../parser/types';
import { multiplyTransform2D, type Transform2DColumns } from '../../../godot/math/transform2d';
import { descendsFromClass } from '../../../godot/classdb/classBaseTypes';
import type { LiveTree } from '../../liveSceneTree';
import { patchedNode, type PatchLookup } from '../../nodePatch';
import { node2dWorldTransform } from '../../node2dWorldTransform';
import { isShownCanvasNode } from '../../canvasScopes';
import { isEmbeddedWindow, isSubViewport, isViewportBoundary } from '../../viewportRender/viewportBoundary';
import { windowEmbedderPathAt } from '../../viewportRender/windowEmbedder';
import type { ViewportFrame } from '../../editRect/windowFrames';
import { viewportLayoutSize, viewportStretchScale } from '../../../nodes/viewport/subviewport/targetSize';
import type { SubViewportContainerProperties } from '../../../nodes/2d/ui/subviewportcontainer/types';
import { parentPathOf } from '../../../utils/nodePath';

/** What placing an item on the stage reads beside the live tree, each by live path. */
export interface StageReads {
  /** The item's `_edit_get_rect`, undefined where `_edit_use_rect` is false. */
  editRectOf(path: string): Rect2 | undefined;
  /** The frame an embedded window's embedder draws it in, undefined where none draws it. */
  windowFrameOf(path: string): ViewportFrame | undefined;
}

/** `get_screen_transform` on the stage: null when unplaced or off a shown viewport (viewport.cpp:4270). */
export function stageTransformOf(
  tree: LiveTree,
  placed: PatchLookup,
  reads: StageReads,
  path: string
): Transform2DColumns | null {
  const global = node2dWorldTransform(tree.roots, tree.ctx, path, placed);
  const viewport = enclosingViewportOf(tree, path);
  if (!global || !viewport) return global;
  const frame = viewportFrameOf(tree, placed, reads, viewport);
  return frame && multiplyTransform2D(frame.transform, global);
}

/** The frame of the viewport at `path` on the stage, or null when the stage does not show it. */
export function viewportFrameOf(
  tree: LiveTree,
  placed: PatchLookup,
  reads: StageReads,
  path: string
): ViewportFrame | null {
  const node = nodeAt(tree, placed, path);
  if (node && isSubViewport(node.type)) return subViewportFrameOf(tree, placed, reads, path, node);
  if (node && isEmbeddedWindow(node.type)) return windowFrameOf(tree, placed, reads, path);
  return null;
}

/** window.cpp:3144-3149: the window's frame in its embedder, then the embedder's on the stage. */
function windowFrameOf(tree: LiveTree, placed: PatchLookup, reads: StageReads, path: string) {
  const frame = reads.windowFrameOf(path);
  const embedder = windowEmbedderPathAt(tree, path);
  if (!frame || embedder === null) return frame ?? null;
  const base = viewportFrameOf(tree, placed, reads, embedder);
  return (
    base && {
      transform: multiplyTransform2D(base.transform, frame.transform),
      visibleSize: frame.visibleSize,
    }
  );
}

/** The frame of a SubViewport, or null when no shown SubViewportContainer holds it. */
function subViewportFrameOf(
  tree: LiveTree,
  placed: PatchLookup,
  reads: StageReads,
  path: string,
  node: TscnNode
): ViewportFrame | null {
  const containerPath = parentPathOf(path);
  const container = containerPath && nodeAt(tree, placed, containerPath);
  if (!container || !containerPath) return null;
  if (!descendsFromClass(container.type, 'SubViewportContainer')) return null;
  if (!isVisibleInTree(tree, placed, containerPath)) return null;
  const screen = stageTransformOf(tree, placed, reads, containerPath);
  if (!screen) return null;
  const { stretch, stretch_shrink } = container.properties as Partial<SubViewportContainerProperties>;
  // viewport.cpp:5527-5529: only a stretching container scales by its shrink.
  const shrink = stretch ? Math.max(1, stretch_shrink ?? 1) : 1;
  const rect = reads.editRectOf(containerPath);
  const forced = stretch && rect ? { x: Math.trunc(rect.w / shrink), y: Math.trunc(rect.h / shrink) } : null;
  const scale = viewportStretchScale(node, forced);
  const base = { a: shrink * scale.x, b: 0, c: 0, d: shrink * scale.y, tx: 0, ty: 0 };
  return { transform: multiplyTransform2D(screen, base), visibleSize: viewportLayoutSize(node, forced) };
}

/** `is_visible_in_tree`, over the patched `visible` of the node and each ancestor. */
export function isVisibleInTree(tree: LiveTree, placed: PatchLookup, path: string): boolean {
  for (let at: string | null = path; at; at = parentPathOf(at)) {
    const node = nodeAt(tree, placed, at);
    if (node && !isShownCanvasNode(node)) return false;
  }
  return true;
}

function enclosingViewportOf(tree: LiveTree, path: string): string | null {
  for (let at = parentPathOf(path); at; at = parentPathOf(at)) {
    const node = tree.at(at)?.step.node;
    if (node && isViewportBoundary(node.type)) return at;
  }
  return null;
}

function nodeAt(tree: LiveTree, placed: PatchLookup, path: string) {
  const node = tree.at(path)?.step.node;
  return node && patchedNode(node, placed.get(path));
}
