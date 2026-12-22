/** Godot's `AABB`: a box from its least corner, with a size that is never negative once built. */

import { CMP_EPSILON } from './math.js';

interface AabbCorner {
  x: number;
  y: number;
  z: number;
}

const AXES = ['x', 'y', 'z'] as const;

export interface Aabb {
  position: AabbCorner;
  size: AabbCorner;
}

/**
 * `AABB::has_surface` (`core/math/aabb.h:53-55`): whether any side of a box of this size is positive.
 * @perFrame
 */
export function hasSurface(size: AabbCorner): boolean {
  return size.x > 0 || size.y > 0 || size.z > 0;
}

/** `AABB()`: the box with no surface, at the origin. */
export const EMPTY_AABB: Aabb = Object.freeze({
  position: Object.freeze({ x: 0, y: 0, z: 0 }),
  size: Object.freeze({ x: 0, y: 0, z: 0 }),
});

/** `AABB(-size / 2, size)`: the box of `size` centred on the origin, as the box gizmos build it. */
export function centredAabb(size: AabbCorner): Aabb {
  return { position: { x: -size.x / 2, y: -size.y / 2, z: -size.z / 2 }, size };
}

/** `AABB(Vector3(-1, -1, -1) * half, Vector3(2, 2, 2) * half)`: the cube round the origin, as the sphere and omni nodes build it. */
export function cubeAabb(half: number): Aabb {
  return centredAabb({ x: 2 * half, y: 2 * half, z: 2 * half });
}

/** `AABB::get_center` (`core/math/aabb.h:131-133`): the middle of the box. */
export function aabbCenter({ position, size }: Aabb): AabbCorner {
  return { x: position.x + size.x * 0.5, y: position.y + size.y * 0.5, z: position.z + size.z * 0.5 };
}

/**
 * `AABB::get_edge` for edges 0 to 11 (`core/math/aabb.cpp:357-417`): each edge's start then its
 * end, as 72 flat `xyz` floats, in the engine's order.
 */
export function aabbEdges({ position, size }: Aabb): number[] {
  const { x: x0, y: y0, z: z0 } = position;
  const x1 = x0 + size.x;
  const y1 = y0 + size.y;
  const z1 = z0 + size.z;
  return [
    ...[x1, y0, z0, x0, y0, z0],
    ...[x1, y0, z1, x1, y0, z0],
    ...[x0, y0, z1, x1, y0, z1],
    ...[x0, y0, z0, x0, y0, z1],
    ...[x0, y1, z0, x1, y1, z0],
    ...[x1, y1, z0, x1, y1, z1],
    ...[x1, y1, z1, x0, y1, z1],
    ...[x0, y1, z1, x0, y1, z0],
    ...[x0, y0, z1, x0, y1, z1],
    ...[x0, y0, z0, x0, y1, z0],
    ...[x1, y0, z0, x1, y1, z0],
    ...[x1, y0, z1, x1, y1, z1],
  ];
}

/**
 * `AABB::get_endpoint` (`core/math/aabb.h:244-264`): corner `index` from 0 to 7. Bit 2 of the index
 * adds the X size, bit 1 the Y size and bit 0 the Z size.
 */
export function aabbEndpoint({ position, size }: Aabb, index: number): AabbCorner {
  return {
    x: position.x + (index & 4 ? size.x : 0),
    y: position.y + (index & 2 ? size.y : 0),
    z: position.z + (index & 1 ? size.z : 0),
  };
}

/** `AABB::get_longest_axis_size` (`core/math/aabb.h:399-410`): the largest of the three sizes. */
export function aabbLongestAxisSize({ size }: Aabb): number {
  return Math.max(size.x, size.y, size.z);
}

/** `AABB::merge_with` (`core/math/aabb.cpp:40-64`): the box that holds both. */
export function mergeAabb(a: Aabb, b: Aabb): Aabb {
  return mergeAabbInto(copyAabbInto(newAabb(), a), b);
}

/**
 * `AABB::merge_with` in place: grows `target` to hold `other`.
 * @canonical merge a box into another in place
 * @perFrame
 */
export function mergeAabbInto(target: Aabb, other: Aabb): Aabb {
  for (let index = 0; index < 3; index++) {
    const axis = AXES[index]!;
    const start = Math.min(target.position[axis], other.position[axis]);
    const end = Math.max(target.position[axis] + target.size[axis], other.position[axis] + other.size[axis]);
    target.position[axis] = start;
    target.size[axis] = end - start;
  }
  return target;
}

/**
 * Copies the values of `source` into `target`, which keeps its own corners.
 * @perFrame
 */
export function copyAabbInto(target: Aabb, { position, size }: Aabb): Aabb {
  for (let index = 0; index < 3; index++) {
    const axis = AXES[index]!;
    target.position[axis] = position[axis];
    target.size[axis] = size[axis];
  }
  return target;
}

function newAabb(): Aabb {
  return { position: { x: 0, y: 0, z: 0 }, size: { x: 0, y: 0, z: 0 } };
}

/** Whether a box is `AABB()`, which a custom box setter takes as none. */
export function isEmptyAabb({ position, size }: Aabb): boolean {
  return [position.x, position.y, position.z, size.x, size.y, size.z].every((c) => c === 0);
}

/**
 * `Transform3D::xform(const AABB &)` (`core/math/transform_3d.h:209-231`): the box that holds `aabb`
 * under `transform`, given as 12 floats, each basis row followed by its origin component.
 */
export function transformAabb(transform: ArrayLike<number>, aabb: Aabb): Aabb {
  return transformAabbInto(newAabb(), transform, 0, aabb);
}

/**
 * `transformAabb` of the 12 floats from `at`, written into `target`, which must not be `aabb`.
 * @canonical transform a box into a target in place
 * @perFrame
 */
export function transformAabbInto(target: Aabb, transform: ArrayLike<number>, at: number, aabb: Aabb): Aabb {
  for (let row = 0; row < 3; row++) {
    let low = transform[at + row * 4 + 3]!;
    let high = low;
    for (let column = 0; column < 3; column++) {
      const element = transform[at + row * 4 + column]!;
      const a = element * aabb.position[AXES[column]!];
      const b = element * (aabb.position[AXES[column]!] + aabb.size[AXES[column]!]);
      low += Math.min(a, b);
      high += Math.max(a, b);
    }
    target.position[AXES[row]!] = low;
    target.size[AXES[row]!] = high - low;
  }
  return target;
}

/**
 * The box of `xyz` points, the first point's box grown by `AABB::expand_to` for each other
 * (`scene/resources/3d/primitive_meshes.cpp:58-70`). `AABB()` for no points.
 */
export function aabbOfPoints(points: ArrayLike<number>): Aabb {
  if (points.length < 3) return EMPTY_AABB;
  const min = [points[0]!, points[1]!, points[2]!];
  const max = [...min];
  for (let i = 3; i + 2 < points.length; i += 3) {
    for (let axis = 0; axis < 3; axis++) {
      min[axis] = Math.min(min[axis]!, points[i + axis]!);
      max[axis] = Math.max(max[axis]!, points[i + axis]!);
    }
  }
  return {
    position: { x: min[0]!, y: min[1]!, z: min[2]! },
    size: { x: max[0]! - min[0]!, y: max[1]! - min[1]!, z: max[2]! - min[2]! },
  };
}

/**
 * Where the box of a mesh surface ends on an axis its vertices span from `min` to `max`: it is never flat.
 * @canonical The least thickness of a mesh surface's box
 * @perFrame rendering_server.cpp:456-458
 */
export function surfaceBoxEnd(min: number, max: number): number {
  return Math.max(max, min + CMP_EPSILON);
}

/** The box of a mesh surface with these `points`. */
export function surfaceAabbOfPoints(points: ArrayLike<number>): Aabb {
  const { position, size } = aabbOfPoints(points);
  const end = (side: number) => surfaceBoxEnd(0, side);
  return { position, size: { x: end(size.x), y: end(size.y), z: end(size.z) } };
}

/** `AABB::has_point` (`aabb.h:328-354`): each test is negated, so a NaN coordinate is inside. */
export function aabbHasPoint({ position, size }: Aabb, point: AabbCorner): boolean {
  return (['x', 'y', 'z'] as const).every(
    (axis) => !(point[axis] < position[axis]) && !(point[axis] > Math.fround(position[axis] + size[axis]))
  );
}
