import * as THREE from 'three';
import { convexHull } from '../../../godot/math/geometry2d.js';
import type { Vector2, Vector3 } from '../../../godot/math/vector.js';
import { fanTriangulate, NO_FLOATS } from '../../../resources/shapes/packedArray';

/** The share of a hull's extent a point may stray from a line or a plane and still count as on it. */
const FLATNESS_TOLERANCE = 1e-5;

/** The debug mesh of a convex shape: its hull edges as segment ends, and its faces wound as Godot does. */
export interface ConvexDebugMesh {
  readonly lines: Float32Array;
  readonly faces: Float32Array;
}

function farthest(
  vertices: readonly THREE.Vector3[],
  distanceTo: (vertex: THREE.Vector3) => number
): THREE.Vector3 {
  return vertices.reduce((best, vertex) => (distanceTo(vertex) > distanceTo(best) ? vertex : best));
}

/** The two ends of a line, the corners of a polygon in order, or null for vertices that span a volume. */
function flatCorners(vertices: readonly THREE.Vector3[]): THREE.Vector3[] | null {
  // Doubles: a float cross product tilts the plane of a sliver off its own corners.
  const from = (vertex: THREE.Vector3) => new THREE.Vector3().subVectors(vertex, vertices[0]!);
  const along = from(farthest(vertices, (vertex) => from(vertex).lengthSq()));
  const extent = along.length();
  const normalTo = (vertex: THREE.Vector3) => from(vertex).cross(along).negate();
  const normal = normalTo(farthest(vertices, (vertex) => normalTo(vertex).lengthSq()));

  if (normal.length() <= FLATNESS_TOLERANCE * extent * extent) {
    const byOffset = [...vertices].sort((a, b) => from(a).dot(along) - from(b).dot(along));
    return [byOffset[0]!, byOffset.at(-1)!];
  }

  normal.normalize();
  if (vertices.some((vertex) => Math.abs(from(vertex).dot(normal)) > FLATNESS_TOLERANCE * extent)) {
    return null;
  }
  const across = normal.clone().cross(along);
  const inPlane = vertices.map((vertex): Vector2 & { vertex: THREE.Vector3 } => ({
    x: from(vertex).dot(along),
    y: from(vertex).dot(across),
    vertex,
  }));
  return convexHull(inPlane)
    .slice(0, -1)
    .map(({ vertex }) => vertex);
}

function flatten(vertices: readonly Vector3[]): Float32Array {
  return Float32Array.from(vertices.flatMap(({ x, y, z }) => [x, y, z]));
}

/** The mesh of distinct points on one line or plane, or null for points a volume hull builder takes. */
export function flatHullMesh(vertices: readonly THREE.Vector3[]): ConvexDebugMesh | null {
  if (vertices.length < 2) return { lines: NO_FLOATS, faces: NO_FLOATS };
  const corners = flatCorners(vertices);
  if (!corners) return null;
  if (corners.length === 2) return { lines: flatten(corners), faces: NO_FLOATS };

  const rim = corners.flatMap((corner, index) => [corner, corners[(index + 1) % corners.length]!]);
  const front = fanTriangulate(corners.map((_, index) => index)).map((index) => corners[index]!);
  return { lines: flatten(rim), faces: flatten([...front, ...[...front].reverse()]) };
}
