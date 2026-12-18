/**
 * The occluder resources of an OccluderInstance3D, and the box `Occluder3D::get_aabb` gives for
 * each: the box of the vertices its mesh builds, grown from `AABB()` (`occluder_instance_3d.cpp:50-58`).
 * The origin is therefore in every box.
 */

import { aabbOfPoints, EMPTY_AABB, type Aabb } from '../math/aabb';
import { TAU } from '../math/math';
import { signedPolygonArea } from '../math/polygonArea';
import { triangulatePolygon } from '../math/triangulate';
import type { Vector2, Vector3 } from '../math/vector';

export type OccluderShape =
  | { kind: 'box'; size: Vector3 }
  | { kind: 'quad'; size: Vector2 }
  | { kind: 'sphere'; radius: number }
  | { kind: 'polygon'; polygon: readonly Vector2[] }
  | { kind: 'array'; vertices: ArrayLike<number>; indices: ArrayLike<number> };

/** `size` of a `QuadOccluder3D` (`occluder_instance_3d.h:89`). */
export const QUAD_OCCLUDER_3D_DEFAULT_SIZE: Vector2 = { x: 1, y: 1 };

/** `size` of a `BoxOccluder3D` (`occluder_instance_3d.h:107`). */
export const BOX_OCCLUDER_3D_DEFAULT_SIZE: Vector3 = { x: 1, y: 1, z: 1 };

/** `radius` of a `SphereOccluder3D` (`occluder_instance_3d.h:127`). */
export const SPHERE_OCCLUDER_3D_DEFAULT_RADIUS = 1;

/** `SphereOccluder3D::RINGS` and `RADIAL_SEGMENTS` (`occluder_instance_3d.h:125-126`). */
const SPHERE_RINGS = 7;
const SPHERE_RADIAL_SEGMENTS = 7;

/** The setters clamp each size component at 0 (`occluder_instance_3d.cpp:190, 234, 300`). */
const atLeastZero = (value: number) => Math.max(value, 0);

/** The triangles an occluder hands the ray caster, in the occluder's own space. */
export interface OccluderMesh {
  readonly vertices: Float32Array;
  readonly indices: Uint32Array;
}

const NO_MESH: OccluderMesh = { vertices: new Float32Array(0), indices: new Uint32Array(0) };

/** `BoxOccluder3D::_update_arrays` (`occluder_instance_3d.cpp:240-281`). */
const BOX_INDICES = [
  0, 1, 2, 2, 3, 0, 1, 5, 6, 6, 2, 1, 7, 6, 5, 5, 4, 7, 4, 0, 3, 3, 7, 4, 4, 5, 1, 1, 0, 4, 3, 2, 6, 6, 7, 3,
];

function boxMesh({ x, y, z }: Vector3): OccluderMesh {
  const [hx, hy, hz] = [atLeastZero(x) / 2, atLeastZero(y) / 2, atLeastZero(z) / 2];
  return {
    vertices: Float32Array.of(
      ...[-hx, -hy, hz, hx, -hy, hz, hx, hy, hz, -hx, hy, hz],
      ...[-hx, -hy, -hz, hx, -hy, -hz, hx, hy, -hz, -hx, hy, -hz]
    ),
    indices: Uint32Array.from(BOX_INDICES),
  };
}

/** `QuadOccluder3D::_update_arrays` (`occluder_instance_3d.cpp:196-208`). */
function quadMesh({ x, y }: Vector2): OccluderMesh {
  const [hx, hy] = [atLeastZero(x) / 2, atLeastZero(y) / 2];
  return {
    vertices: Float32Array.of(-hx, -hy, 0, -hx, hy, 0, hx, hy, 0, hx, -hy, 0),
    indices: Uint32Array.of(0, 1, 2, 0, 2, 3),
  };
}

/** `SphereOccluder3D::_update_arrays` (`occluder_instance_3d.cpp:310-349`). */
function sphereMesh(radius: number): OccluderMesh {
  const scale = atLeastZero(radius);
  const vertices: number[] = [];
  const indices: number[] = [];
  const rowLength = SPHERE_RADIAL_SEGMENTS + 1;
  for (let ring = 0; ring <= SPHERE_RINGS + 1; ring++) {
    const v = ring / (SPHERE_RINGS + 1);
    const ringRadius = Math.sin(Math.PI * v);
    const y = Math.cos(Math.PI * v);
    const [previous, current] = [(ring - 1) * rowLength, ring * rowLength];
    for (let segment = 0; segment <= SPHERE_RADIAL_SEGMENTS; segment++) {
      const u = segment / SPHERE_RADIAL_SEGMENTS;
      vertices.push(
        Math.cos(u * TAU) * ringRadius * scale,
        y * scale,
        Math.sin(u * TAU) * ringRadius * scale
      );
      if (segment > 0 && ring > 0)
        indices.push(
          ...[previous + segment - 1, previous + segment, current + segment - 1],
          ...[previous + segment, current + segment, current + segment - 1]
        );
    }
  }
  return { vertices: Float32Array.from(vertices), indices: Uint32Array.from(indices) };
}

/** No mesh when it cannot triangulate (occluder_instance_3d.cpp:375). */
function polygonMesh(polygon: readonly Vector2[]): OccluderMesh {
  if (polygon.length < 3) return NO_MESH;
  const clockwise = signedPolygonArea(polygon) > 0 ? [...polygon].reverse() : polygon;
  const indices = triangulatePolygon(clockwise);
  if (indices.length < 3) return NO_MESH;
  return {
    vertices: Float32Array.from(clockwise.flatMap(({ x, y }) => [x, y, 0])),
    indices: Uint32Array.from(indices),
  };
}

/** The mesh `Occluder3D::_update` builds for `shape`. */
export function occluderMesh(shape: OccluderShape): OccluderMesh {
  switch (shape.kind) {
    case 'box':
      return boxMesh(shape.size);
    case 'quad':
      return quadMesh(shape.size);
    case 'sphere':
      return sphereMesh(shape.radius);
    case 'polygon':
      return polygonMesh(shape.polygon);
    case 'array':
      return { vertices: Float32Array.from(shape.vertices), indices: Uint32Array.from(shape.indices) };
  }
}

/** `Occluder3D::get_aabb` (`occluder_instance_3d.cpp:120-122`). */
export function occluderAabb(shape: OccluderShape): Aabb {
  const { vertices } = occluderMesh(shape);
  return vertices.length === 0 ? EMPTY_AABB : aabbOfPoints([0, 0, 0, ...vertices]);
}
