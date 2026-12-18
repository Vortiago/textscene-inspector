import { EMPTY_AABB, type Aabb } from '../../../../godot/math/aabb';
import { PARTICLE_INSTANCE_FLOATS } from '../../../../godot/scene/cpuParticles.js';
import type { CPUParticles3DProperties } from './types';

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
  if (visibilityAabb) return copyInto(target, visibilityAabb);
  if (mesh === undefined || rows.length === 0) return copyInto(target, EMPTY_AABB);
  if (!meshAabb) return false;
  for (let at = 0; at < rows.length; at += PARTICLE_INSTANCE_FLOATS)
    mergeRowBox(target, rows, at, meshAabb, at === 0);
  return true;
}

/** `Transform3D::xform(const AABB &)` of the row at `at`, merged as `AABB::merge_with` (aabb.cpp:40-64). */
function mergeRowBox(target: Aabb, rows: Float32Array, at: number, mesh: Aabb, isFirst: boolean): void {
  for (let row = 0; row < 3; row++) {
    let low = rows[at + row * 4 + 3]!;
    let high = low;
    for (let column = 0; column < 3; column++) {
      const element = rows[at + row * 4 + column]!;
      const a = element * axisOf(mesh.position, column);
      const b = element * (axisOf(mesh.position, column) + axisOf(mesh.size, column));
      low += Math.min(a, b);
      high += Math.max(a, b);
    }
    const size = high - low;
    if (isFirst) {
      setAxis(target.position, row, low);
      setAxis(target.size, row, size);
      continue;
    }
    const position = axisOf(target.position, row);
    const start = Math.min(position, low);
    const end = Math.max(position + axisOf(target.size, row), low + size);
    setAxis(target.position, row, start);
    setAxis(target.size, row, end - start);
  }
}

function axisOf(corner: Aabb['position'], axis: number): number {
  return axis === 0 ? corner.x : axis === 1 ? corner.y : corner.z;
}

function setAxis(corner: Aabb['position'], axis: number, value: number): void {
  if (axis === 0) corner.x = value;
  else if (axis === 1) corner.y = value;
  else corner.z = value;
}

function copyInto(target: Aabb, { position, size }: Aabb): true {
  target.position.x = position.x;
  target.position.y = position.y;
  target.position.z = position.z;
  target.size.x = size.x;
  target.size.y = size.y;
  target.size.z = size.z;
  return true;
}
