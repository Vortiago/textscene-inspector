import type { ShadowOccluder } from '../../shaders/canvas/canvasShadowAtlas.js';
import type { Rect2 } from '../../godot/math/rect2.js';
import type { ShadowedLight } from './lightRows.js';
import { truncate } from '@textscene/utils/truncate';
import type { Vector2 } from '../../godot/math/vector.js';
import { convexMeets, edgeNormalsInto, meetsCasterAxes, RECT_AXES, type Quad2 } from './shadowCasterEdges.js';

/** An occluder of one render, with its mask and its bounds in viewport pixels for the culls. */
export interface FrameOccluder extends ShadowOccluder {
  readonly lightMask: number;
  readonly bounds: Quad2;
}

const pointRect = new Float64Array(8);

/** The mask and texture rect select the occluders (`renderer_canvas_render_rd.cpp:1056`). @perFrame */
export function pointOccludersInto(
  out: number[],
  light: Extract<ShadowedLight, { kind: 'point' }>,
  occluders: readonly FrameOccluder[]
): number[] {
  const mask = light.term.shadow.itemCullMask;
  const first = light.rect[0];
  const opposite = light.rect[2];
  pointRect[0] = pointRect[6] = first.x;
  pointRect[1] = pointRect[3] = first.y;
  pointRect[2] = pointRect[4] = opposite.x;
  pointRect[5] = pointRect[7] = opposite.y;
  // Project the light onto its two fixed axes once, even when its corners run backwards.
  const left = Math.min(first.x, opposite.x);
  const top = Math.min(first.y, opposite.y);
  const right = Math.max(first.x, opposite.x);
  const bottom = Math.max(first.y, opposite.y);
  const finite =
    Number.isFinite(left) && Number.isFinite(right) && Number.isFinite(top) && Number.isFinite(bottom);
  let count = 0;
  for (let i = 0; i < occluders.length; i++) {
    const occluder = occluders[i]!;
    if ((occluder.lightMask & mask) === 0) continue;
    const bounds = occluder.bounds;
    // A non-finite corner can drop out of a projection. Keep the general comparison in that case.
    if (!finite) {
      if (convexMeets(pointRect, RECT_AXES, bounds)) out[count++] = i;
      continue;
    }
    const a = bounds[0];
    const b = bounds[1];
    const c = bounds[2];
    const d = bounds[3];
    if (
      Math.max(a.x, b.x, c.x, d.x) < left ||
      Math.min(a.x, b.x, c.x, d.x) > right ||
      Math.max(a.y, b.y, c.y, d.y) < top ||
      Math.min(a.y, b.y, c.y, d.y) > bottom
    )
      continue;
    if (meetsCasterAxes(pointRect, bounds)) out[count++] = i;
  }
  truncate(out, count);
  return out;
}

/** Rewritten by each `directionalOccludersInto`, which reads them before it returns. */
const corners: [Vector2, Vector2, Vector2, Vector2] = [
  { x: 0, y: 0 },
  { x: 0, y: 0 },
  { x: 0, y: 0 },
  { x: 0, y: 0 },
];
const swept = new Float64Array(16);
const sweptAxes: [Vector2, Vector2, Vector2] = [
  { x: 0, y: 0 },
  { x: 0, y: 0 },
  { x: 0, y: 0 },
];

/**
 * Occluders that meet `clip_rect` swept toward the light (`renderer_viewport.cpp:567-631`), into `out`.
 * @perFrame
 */
export function directionalOccludersInto(
  out: ShadowOccluder[],
  light: Extract<ShadowedLight, { kind: 'directional' }>,
  { x, y, w, h }: Rect2,
  occluders: readonly FrameOccluder[]
): ShadowOccluder[] {
  const length = Math.hypot(light.onScreen.c, light.onScreen.d);
  // A zero axis normalises to zero in Godot, so the view sweeps nowhere instead of to NaN.
  const back = length > 0 ? light.term.maxDistance / length : 0;
  const sweepX = -light.onScreen.c * back;
  const sweepY = -light.onScreen.d * back;
  setCorner(corners[0], x, y);
  setCorner(corners[1], x + w, y);
  setCorner(corners[2], x + w, y + h);
  setCorner(corners[3], x, y + h);
  for (let i = 0; i < 4; i++) {
    const { x: cx, y: cy } = corners[i]!;
    swept[i * 4] = cx;
    swept[i * 4 + 1] = cy;
    swept[i * 4 + 2] = cx + sweepX;
    swept[i * 4 + 3] = cy + sweepY;
  }
  edgeNormalsInto(sweptAxes, corners);
  setCorner(sweptAxes[2], -sweepY, sweepX);
  const mask = light.term.shadow.itemCullMask;
  let kept = 0;
  for (let i = 0; i < occluders.length; i++) {
    const occluder = occluders[i]!;
    if ((occluder.lightMask & mask) !== 0 && convexMeets(swept, sweptAxes, occluder.bounds))
      out[kept++] = occluder;
  }
  truncate(out, kept);
  return out;
}

function setCorner(corner: Vector2, x: number, y: number): void {
  corner.x = x;
  corner.y = y;
}
