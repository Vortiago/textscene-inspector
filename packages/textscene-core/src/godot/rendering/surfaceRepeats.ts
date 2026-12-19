import { clamp } from '../math/math.js';

const f = Math.fround;

/** `RenderElementInfo::MAX_REPEATS` (`render_forward_clustered.h:446`). */
export const MAX_REPEATS = (1 << 20) - 1;

/** `InstanceData` in std430 bytes (`scene_forward_clustered_inc.glsl:338-353`). */
export const INSTANCE_DATA_BYTES = 176;

/** `depth_layer` has 4 bits (`render_forward_clustered.h:513`). */
const DEPTH_LAYERS = 16;

/** The fields of `sort_key1` below the material (render_forward_clustered.h:505-519). */
export interface SurfaceKey {
  /** The mesh, as Godot's `geometry_id` numbers it. */
  geometryId: number;
  surfaceIndex: number;
  depthLayer: number;
  usesLightmap: boolean;
  usesProjector: boolean;
  usesSoftShadow: boolean;
  /** The LOD the draw picks, 0 for the full surface. */
  lodIndex: number;
}

/** One element of a render list, as `_fill_instance_data` reads it to count repeats. */
export interface RepeatedSurface {
  readonly key: SurfaceKey;
  /** False for a MultiMesh and for an instance with its own buffers, such as a skinned mesh (`:866`). */
  readonly canRepeat: boolean;
  readonly isMirrored: boolean;
}

/**
 * `CLAMP(int(depth * 16 / z_max), 0, 15)` (`render_forward_clustered.cpp:957`).
 * @perFrame
 */
export function depthLayer(depth: number, zMax: number): number {
  // `| 0` is C's int(): it truncates to an int32, with no negative zero.
  const layer = f(f(depth * DEPTH_LAYERS) / f(zMax)) | 0;
  return clamp(layer, 0, DEPTH_LAYERS - 1);
}

/**
 * Leaves out `uses_forward_gi`, which only VoxelGI and SDFGI set (render_forward_clustered.h:505-519).
 * @canonical Order two surfaces by Godot's repeat sort key
 * @perFrame
 */
export function compareSurfaceKeys(a: SurfaceKey, b: SurfaceKey): number {
  if (a.geometryId !== b.geometryId) return a.geometryId - b.geometryId;
  if (a.surfaceIndex !== b.surfaceIndex) return a.surfaceIndex - b.surfaceIndex;
  if (a.depthLayer !== b.depthLayer) return a.depthLayer - b.depthLayer;
  if (a.usesLightmap !== b.usesLightmap) return Number(a.usesLightmap) - Number(b.usesLightmap);
  if (a.usesProjector !== b.usesProjector) return Number(a.usesProjector) - Number(b.usesProjector);
  if (a.usesSoftShadow !== b.usesSoftShadow) return Number(a.usesSoftShadow) - Number(b.usesSoftShadow);
  return a.lodIndex - b.lodIndex;
}

/**
 * The caller has matched the two materials (render_forward_clustered.cpp:866-868).
 * @perFrame
 */
export function repeatsPrevious(
  previous: RepeatedSurface,
  surface: RepeatedSurface,
  repeats: number,
  most = MAX_REPEATS
): boolean {
  if (!previous.canRepeat || !surface.canRepeat || repeats >= most) return false;
  return surface.isMirrored === previous.isMirrored && compareSurfaceKeys(previous.key, surface.key) === 0;
}
