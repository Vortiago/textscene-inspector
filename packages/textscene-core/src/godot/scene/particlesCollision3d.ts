/** Godot 4.6.3's GPUParticlesCollisionSDF3D and GPUParticlesCollisionHeightField3D facts a scene's properties carry. */

import { enumNamesByValue, relabelEnumNames } from '../classdb/enumNames.js';

/** `GPUParticlesCollisionSDF3D::Resolution` without `RESOLUTION_MAX` (`scene/3d/gpu_particles_collision_3d.h:99-107`). */
const SdfResolution = {
  RESOLUTION_16: 0,
  RESOLUTION_32: 1,
  RESOLUTION_64: 2,
  RESOLUTION_128: 3,
  RESOLUTION_256: 4,
  RESOLUTION_512: 5,
} as const;

/** `GPUParticlesCollisionHeightField3D::Resolution` without `RESOLUTION_MAX` (`gpu_particles_collision_3d.h:211-219`). */
const HeightFieldResolution = {
  RESOLUTION_256: 0,
  RESOLUTION_512: 1,
  RESOLUTION_1024: 2,
  RESOLUTION_2048: 3,
  RESOLUTION_4096: 4,
  RESOLUTION_8192: 5,
} as const;

/** `GPUParticlesCollisionHeightField3D::UpdateMode` (`gpu_particles_collision_3d.h:221-224`). */
const HeightFieldUpdateMode = {
  WHEN_MOVED: 0,
  ALWAYS: 1,
} as const;

/** A `RESOLUTION_256` member as the texel count the hint string prints, `256`. */
function texelCount(name: string): string {
  return name.replace('RESOLUTION_', '');
}

/** Each SDF resolution by its integer, spelled as its texel count (`gpu_particles_collision_3d.cpp:555`). */
export const GPU_PARTICLES_COLLISION_SDF_3D_RESOLUTION_NAMES = relabelEnumNames(
  enumNamesByValue(SdfResolution),
  texelCount
);

/** Each height field resolution by its integer, spelled as its texel count (`gpu_particles_collision_3d.cpp:734`). */
export const GPU_PARTICLES_COLLISION_HEIGHT_FIELD_3D_RESOLUTION_NAMES = relabelEnumNames(
  enumNamesByValue(HeightFieldResolution),
  texelCount
);

/** Each update mode by its integer, spelled as its constant without `UPDATE_MODE_` (`gpu_particles_collision_3d.cpp:735`). */
export const GPU_PARTICLES_COLLISION_HEIGHT_FIELD_3D_UPDATE_MODE_NAMES =
  enumNamesByValue(HeightFieldUpdateMode);

/** `GPUParticlesCollisionSDF3D`'s default resolution (`gpu_particles_collision_3d.h:115`). */
export const GPU_PARTICLES_COLLISION_SDF_3D_DEFAULT_RESOLUTION = SdfResolution.RESOLUTION_64;

/** The resolutions the SDF gizmo has a cell count for: an index past its table has no Godot value (`gpu_particles_collision_3d_gizmo_plugin.cpp:267`). */
export const GPU_PARTICLES_COLLISION_SDF_3D_RESOLUTION_VALUES: readonly number[] =
  Object.values(SdfResolution);

/** The resolutions a height field takes (`gpu_particles_collision_3d.cpp:781`). */
export const GPU_PARTICLES_COLLISION_HEIGHT_FIELD_3D_RESOLUTION_VALUES: readonly number[] =
  Object.values(HeightFieldResolution);

/** `GPUParticlesCollisionHeightField3D`'s default resolution (`gpu_particles_collision_3d.h:229`). */
export const GPU_PARTICLES_COLLISION_HEIGHT_FIELD_3D_DEFAULT_RESOLUTION =
  HeightFieldResolution.RESOLUTION_1024;

/** The texels along the longest side of a height field resolution (`particles_storage.cpp:1816`). */
function gpuParticlesCollisionHeightFieldTexels(resolution: number): number {
  return 256 << resolution;
}

/**
 * A height field's texture size, from the unscaled extents (`particles_storage.cpp:1817-1824`).
 * @perFrame
 */
export function gpuParticlesCollisionHeightFieldSize(
  size: { readonly x: number; readonly z: number },
  resolution: number
): [number, number] {
  const texels = gpuParticlesCollisionHeightFieldTexels(resolution);
  if (size.x > size.z) return [texels, Math.trunc((size.z / size.x) * texels)];
  return [Math.trunc((size.x / size.z) * texels), texels];
}

/** The cells along the longest side of a resolution: 16, 32, 64, 128, 256 or 512 (`gpu_particles_collision_3d_gizmo_plugin.cpp:267-268`). */
export function gpuParticlesCollisionSdfCells(resolution: number): number {
  return 16 << resolution;
}

/** `gpu_particles_collision_3d.h:39,273`. */
export const GPU_PARTICLES_COLLISION_3D_DEFAULT_CULL_MASK = 0xffffffff;

/** The default radius (`gpu_particles_collision_3d.h:58,304`). */
export const GPU_PARTICLES_COLLISION_SPHERE_3D_DEFAULT_RADIUS = 1;
