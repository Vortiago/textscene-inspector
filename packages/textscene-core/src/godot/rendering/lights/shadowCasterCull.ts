/** RendererSceneCull enables the tighter shadow cull by default (renderer_scene_cull.cpp:4387). */
export const DEFAULT_TIGHTER_SHADOW_CASTER_CULLING = true;

/** RenderingLightCuller::MAX_CULL_PLANES (rendering_light_culler.h:125). */
export const MAX_SHADOW_CULL_PLANES = 17;

/** Silhouette corners by mask of back-facing planes (rendering_light_culler.cpp:569-638). */
export const SHADOW_SILHOUETTES: readonly (readonly number[])[] = [
  [],
  [7, 6, 4, 5],
  [1, 0, 2, 3],
  [],
  [1, 5, 4, 0],
  [1, 5, 7, 6, 4, 0],
  [4, 0, 2, 3, 1, 5],
  [5, 7, 6, 4, 0, 2, 3, 1],
  [0, 4, 6, 2],
  [0, 4, 5, 7, 6, 2],
  [6, 2, 3, 1, 0, 4],
  [2, 3, 1, 0, 4, 5, 7, 6],
  [0, 1, 5, 4, 6, 2],
  [0, 1, 5, 7, 6, 2],
  [6, 2, 3, 1, 5, 4],
  [2, 3, 1, 5, 7, 6],
  [2, 6, 7, 3],
  [2, 6, 4, 5, 7, 3],
  [7, 3, 1, 0, 2, 6],
  [3, 1, 0, 2, 6, 4, 5, 7],
  [],
  [2, 6, 4, 0, 1, 5, 7, 3],
  [7, 3, 1, 5, 4, 0, 2, 6],
  [],
  [2, 0, 4, 6, 7, 3],
  [2, 0, 4, 5, 7, 3],
  [7, 3, 1, 0, 4, 6],
  [3, 1, 0, 4, 5, 7],
  [2, 0, 1, 5, 4, 6, 7, 3],
  [2, 0, 1, 5, 7, 3],
  [7, 3, 1, 5, 4, 6],
  [3, 1, 5, 7],
  [3, 7, 5, 1],
  [3, 7, 6, 4, 5, 1],
  [5, 1, 0, 2, 3, 7],
  [7, 6, 4, 5, 1, 0, 2, 3],
  [3, 7, 5, 4, 0, 1],
  [3, 7, 6, 4, 0, 1],
  [5, 4, 0, 2, 3, 7],
  [7, 6, 4, 0, 2, 3],
  [],
  [3, 7, 6, 2, 0, 4, 5, 1],
  [5, 1, 0, 4, 6, 2, 3, 7],
  [],
  [3, 7, 5, 4, 6, 2, 0, 1],
  [3, 7, 6, 2, 0, 1],
  [5, 4, 6, 2, 3, 7],
  [7, 6, 2, 3],
  [3, 2, 6, 7, 5, 1],
  [3, 2, 6, 4, 5, 1],
  [5, 1, 0, 2, 6, 7],
  [1, 0, 2, 6, 4, 5],
  [3, 2, 6, 7, 5, 4, 0, 1],
  [3, 2, 6, 4, 0, 1],
  [5, 4, 0, 2, 6, 7],
  [6, 4, 0, 2],
  [3, 2, 0, 4, 6, 7, 5, 1],
  [3, 2, 0, 4, 5, 1],
  [5, 1, 0, 4, 6, 7],
  [1, 0, 4, 5],
  [],
  [3, 2, 0, 1],
  [5, 4, 6, 7],
  [],
];

/**
 * Very long edges can also give a nearly flat triangle (rendering_light_culler.h:168-195).
 * @perFrame
 */
export function skipsShadowEdge(a: number, b: number, c: number): boolean {
  const longer = Math.max(a, b);
  const longest = Math.max(longer, c);
  const shortSum = Math.min(a, b) + Math.min(longer, c);
  return longest <= 0.001 || (shortSum - longest) / longest < 0.001;
}
