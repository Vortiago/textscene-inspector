/**
 * The paint of a subtree mounted with no shared live tree, as a component test mounts one drawn
 * node: each node allocates its children's runs from its own, in the order the paint pass would.
 * Test-only, like the rest of `testing/`. The test setup installs it before each file's tests.
 */

import type { TscnNode } from '../../parser/types';
import {
  allocatePaintRange,
  behindRangesOf,
  canvasRootRanges,
  hostsOwnCanvas,
  packPaintRanges,
  paintRangeSize,
  pieceSize,
  paintLayoutOf,
  WHOLE_CANVAS_RANGE,
  type AllocatedPaintRange,
  type PaintRange,
} from '../canvasPaintOrder';
import { isViewportBoundary } from '../viewportRender/viewportBoundary';
import type { CanvasItemPaint } from '../canvasItemPass/canvasItemPaint';
import type { PaintFrame } from '../canvasItemPass/nodePaint';
import type { DetachedPaint } from '../canvasItemPass/detachedPaintSlot';
import { paintRoomOf } from '../canvasItemPass/paintRoom';
import { inSortOrder } from '../ySortOrder';

/** `allocatePaintRange` for `node`'s own children, with the layout the node declares. */
export function allocateNodePaintRange(range: PaintRange, node: TscnNode): AllocatedPaintRange {
  return allocatePaintRange(range, node.children, paintLayoutOf(node, node.children));
}

type RunsByNode = ReadonlyMap<TscnNode, PaintRange>;

const NO_RUNS: RunsByNode = new Map();

/** The frame of a detached subtree whose root owns `range`, where `canvasRoots` take theirs. */
export function detachedFrame(range: PaintRange, canvasRoots: RunsByNode = NO_RUNS): PaintFrame {
  return { kind: 'detached', range, canvasRoots, front: NO_RUNS };
}

/** The frame of the detached `root`, which owns `range`. */
function frameOf(root: TscnNode, range: PaintRange, canvasRoots: RunsByNode): PaintFrame {
  return { kind: 'detached', range, canvasRoots, front: frontRunsOf(root, range) };
}

/** The run of each internal front child of `node`, which owns `range`, as the paint pass packs them. */
function frontRunsOf(node: TscnNode, range: PaintRange): RunsByNode {
  const front = paintRoomOf(node.type).frontChildren?.(node) ?? [];
  if (front.length === 0) return NO_RUNS;
  const room = allocateNodePaintRange(range, node).front;
  const ranges = packPaintRanges(room, front.map(paintRangeSize), room.base);
  return new Map(front.map((child, index) => [child, ranges[index]!]));
}

/** The run a frame gives `node`: a detached frame's own or an internal front child's, or the whole canvas. */
function rangeOf(frame: PaintFrame, node: TscnNode): PaintRange {
  if (frame.kind === 'tree') return WHOLE_CANVAS_RANGE;
  return (frame.kind === 'detached' && frame.front.get(node)) || frame.range;
}

function canvasRootsOf(frame: PaintFrame): RunsByNode {
  return frame.kind === 'detached' ? frame.canvasRoots : NO_RUNS;
}

/** The paint of `node` owning `range`, and the run each child owns. */
function localPaint(range: PaintRange, node: TscnNode): { paint: CanvasItemPaint; children: PaintRange[] } {
  // A sub-viewport is a canvas of its own, whose runs start at the beginning.
  const allocated = allocateNodePaintRange(isViewportBoundary(node.type) ? WHOLE_CANVAS_RANGE : range, node);
  return {
    paint: {
      range,
      own: allocated.self,
      front: allocated.front,
      layer: allocated.layer,
      back: allocated.back,
      tail: allocated.tail,
      behind: behindRangesOf(node.children, allocated.children),
    },
    children: allocated.children,
  };
}

export const DETACHED_PAINT: DetachedPaint = {
  nodePaint: (frame, node) => localPaint(rangeOf(frame, node), node).paint,

  childFrames(frame, node, paint) {
    const { children } = localPaint(paint.range, node);
    const canvasRoots = hostsOwnCanvas(node)
      ? canvasRootRanges(node.children, children)
      : canvasRootsOf(frame);
    return {
      children: node.children.map((child, index) =>
        frameOf(child, canvasRoots.get(child) ?? children[index]!, canvasRoots)
      ),
      tail: detachedFrame(paint.tail, canvasRoots),
    };
  },

  rootFrames(roots) {
    const ranges = allocatePaintRange(WHOLE_CANVAS_RANGE, roots).children;
    const canvasRoots = canvasRootRanges(roots, ranges);
    return roots.map((root, index) => frameOf(root, canvasRoots.get(root) ?? ranges[index]!, canvasRoots));
  },

  // The runs packed in sort order after the node's own sequence, as one flat sort orders them.
  sortFrames(items, paint, tail) {
    const sorted = inSortOrder(items, (item) => item.sortY);
    const ranges = packPaintRanges(paint.range, sorted.map(pieceSize), paint.own + 1);
    return new Map(sorted.map((item, i) => [item, detachedFrame(ranges[i]!, canvasRootsOf(tail))]));
  },
};
