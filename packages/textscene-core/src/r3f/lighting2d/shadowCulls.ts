import type { ShadowOccluder } from '../../shaders/canvas/canvasShadowAtlas.js';
import type { Rect2 } from '../../godot/math/rect2.js';
import type { TargetView } from '../canvasShader/targetView.js';
import type { ShadowedLight } from './lightRows.js';
import { convexBoundsTest, edgeNormals, lightRectTest, type Quad2 } from './shadowCasterEdges.js';

/** An occluder of one render, with its mask and its bounds in viewport pixels for the culls. */
export interface FrameOccluder extends ShadowOccluder {
  readonly lightMask: number;
  readonly bounds: Quad2;
}

/** The occluders a point light draws: its mask and its rect (`renderer_canvas_render_rd.cpp:1056`). */
export function pointOccluders(
  light: Extract<ShadowedLight, { kind: 'point' }>,
  occluders: readonly FrameOccluder[]
): number[] {
  const mask = light.term.shadow.itemCullMask;
  const [min, , max] = light.rect;
  const meetsRect = lightRectTest({ minX: min.x, minY: min.y, maxX: max.x, maxY: max.y });
  return occluders.flatMap((occluder, index) =>
    (occluder.lightMask & mask) !== 0 && meetsRect(occluder.bounds) ? [index] : []
  );
}

/** The viewport's rect in its own pixels, `clip_rect`. */
export function clipRect({ viewport, size }: TargetView): Rect2 {
  const { width, height } = viewport ?? size;
  return { x: 0, y: 0, w: width, h: height };
}

/** Occluders that meet the viewport swept toward the light (`renderer_viewport.cpp:567-631`). */
export function directionalOccluders(
  light: Extract<ShadowedLight, { kind: 'directional' }>,
  { w, h }: Rect2,
  occluders: readonly FrameOccluder[]
): ShadowOccluder[] {
  const length = Math.hypot(light.onScreen.c, light.onScreen.d);
  // A zero axis normalises to zero in Godot, so the view sweeps nowhere instead of to NaN.
  const back = length > 0 ? light.term.maxDistance / length : 0;
  const sweep = { x: -light.onScreen.c * back, y: -light.onScreen.d * back };
  const corners: Quad2 = [
    { x: 0, y: 0 },
    { x: w, y: 0 },
    { x: w, y: h },
    { x: 0, y: h },
  ];
  const swept = corners.flatMap(({ x, y }) => [x, y, x + sweep.x, y + sweep.y]);
  const meets = convexBoundsTest(swept, [...edgeNormals(corners), { x: -sweep.y, y: sweep.x }]);
  const mask = light.term.shadow.itemCullMask;
  return occluders.filter((occluder) => (occluder.lightMask & mask) !== 0 && meets(occluder.bounds));
}
