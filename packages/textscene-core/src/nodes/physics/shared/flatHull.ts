import { convexHull } from '../../../godot/math/geometry2d.js';
import {
  vector3CrossOf,
  vector3DotOf,
  vector3Length,
  vector3Sub,
  vector3Unit,
  type Vector2,
  type Vector3,
} from '../../../godot/math/vector.js';
import { NO_FLOATS } from '../../../resources/shapes/packedArray';
import { vector3At, vector3Count } from '../../../resources/shapes/packedElements';

/** The share of a hull's extent a point may stray from a line or a plane and still count as on it. */
const FLATNESS_TOLERANCE = 1e-5;

/** The debug mesh of a convex shape: its hull edges as segment ends, and its faces wound as Godot does. */
export interface ConvexDebugMesh {
  readonly lines: Float32Array;
  readonly faces: Float32Array;
}

const lengthOf = ({ x, y, z }: Vector3): number => vector3Length(x, y, z);

function farthest(vertices: readonly Vector3[], distanceTo: (vertex: Vector3) => number): Vector3 {
  return vertices.reduce((best, vertex) => (distanceTo(vertex) > distanceTo(best) ? vertex : best));
}

/** The two ends of a line, the corners of a polygon in order, or null for vertices that span a volume. */
function flatCorners(vertices: readonly Vector3[]): Vector3[] | null {
  const from = (vertex: Vector3) => vector3Sub(vertex, vertices[0]!);
  const along = from(farthest(vertices, (vertex) => lengthOf(from(vertex))));
  const extent = lengthOf(along);
  const normalTo = (vertex: Vector3) => vector3CrossOf(along, from(vertex));
  const normal = normalTo(farthest(vertices, (vertex) => lengthOf(normalTo(vertex))));

  if (lengthOf(normal) <= FLATNESS_TOLERANCE * extent * extent) {
    const byOffset = [...vertices].sort(
      (a, b) => vector3DotOf(from(a), along) - vector3DotOf(from(b), along)
    );
    return [byOffset[0]!, byOffset.at(-1)!];
  }

  const up = vector3Unit(normal);
  if (vertices.some((vertex) => Math.abs(vector3DotOf(from(vertex), up)) > FLATNESS_TOLERANCE * extent)) {
    return null;
  }
  const across = vector3CrossOf(up, along);
  const inPlane = vertices.map((vertex): Vector2 & { vertex: Vector3 } => ({
    x: vector3DotOf(from(vertex), along),
    y: vector3DotOf(from(vertex), across),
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
export function flatHullMesh(points: Float32Array): ConvexDebugMesh | null {
  const vertices = Array.from({ length: vector3Count(points) }, (_, index) => vector3At(points, index));
  if (vertices.length < 2) return { lines: NO_FLOATS, faces: NO_FLOATS };
  const corners = flatCorners(vertices);
  if (!corners) return null;
  if (corners.length === 2) return { lines: flatten(corners), faces: NO_FLOATS };

  const rim = corners.flatMap((corner, index) => [corner, corners[(index + 1) % corners.length]!]);
  const front = corners.slice(1, -1).flatMap((corner, index) => [corners[0]!, corner, corners[index + 2]!]);
  return { lines: flatten(rim), faces: flatten([...front, ...[...front].reverse()]) };
}
