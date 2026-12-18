import {
  copyAabbInto,
  EMPTY_AABB,
  mergeAabbInto,
  transformAabbInto,
  type Aabb,
} from '../../../../godot/math/aabb';
import { PARTICLE_INSTANCE_FLOATS } from '../../../../godot/scene/cpuParticles.js';
import type { CPUParticles3DProperties } from './types';

/** Written only by writeRowsAabb, for one row's box before it merges. */
const ROW_BOX: Aabb = { position: { x: 0, y: 0, z: 0 }, size: { x: 0, y: 0, z: 0 } };

/**
 * Writes the box of `rows` into `target` (mesh_storage.cpp:1832), false while the mesh's box is unknown.
 * @perFrame
 */
export function writeParticlesAabb(
  target: Aabb,
  { visibilityAabb, mesh }: CPUParticles3DProperties,
  rows: Float32Array,
  meshAabb: Aabb | null
): boolean {
  if (visibilityAabb) copyAabbInto(target, visibilityAabb);
  else if (mesh === undefined || rows.length === 0) copyAabbInto(target, EMPTY_AABB);
  else if (!meshAabb) return false;
  else writeRowsAabb(target, rows, meshAabb);
  return true;
}

/** @perFrame */
function writeRowsAabb(target: Aabb, rows: Float32Array, meshAabb: Aabb): void {
  transformAabbInto(target, rows, 0, meshAabb);
  for (let at = PARTICLE_INSTANCE_FLOATS; at < rows.length; at += PARTICLE_INSTANCE_FLOATS)
    mergeAabbInto(target, transformAabbInto(ROW_BOX, rows, at, meshAabb));
}
