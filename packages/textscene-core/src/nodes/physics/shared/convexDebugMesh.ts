import * as THREE from 'three';
import {
  FLOATS_PER_TRIANGLE,
  FLOATS_PER_VERTEX,
  normalizedVector3,
  vector3Cross,
  vector3Dot,
  type Vector3,
} from '../../../godot/math/vector.js';
import { flatHullMesh, type ConvexDebugMesh } from './flatHull';

/** An angle under 0.1 degrees, which float rounding in a coplanar triangulation stays within. */
const COPLANAR_NORMAL_DOT = 1 - 1e-6;

interface HullEdge {
  start: readonly number[];
  end: readonly number[];
  normals: Array<[number, number, number]>;
}

function vertexAt(array: ArrayLike<number>, index: number): Vector3 {
  const at = index * FLOATS_PER_VERTEX;
  return { x: array[at]!, y: array[at + 1]!, z: array[at + 2]! };
}

function triangleNormal(a: Vector3, b: Vector3, c: Vector3): [number, number, number] {
  const cross = vector3Cross([b.x - a.x, b.y - a.y, b.z - a.z], [c.x - a.x, c.y - a.y, c.z - a.z]);
  return normalizedVector3(...cross);
}

/** One entry per undirected edge, holding the normal of each triangle that has it. */
function edgesOfTriangles(triangles: ArrayLike<number>): Map<string, HullEdge> {
  const edges = new Map<string, HullEdge>();
  for (let first = 0; first + FLOATS_PER_TRIANGLE <= triangles.length; first += FLOATS_PER_TRIANGLE) {
    const corners = [0, 1, 2].map((corner) => vertexAt(triangles, first / FLOATS_PER_VERTEX + corner));
    const normal = triangleNormal(corners[0]!, corners[1]!, corners[2]!);
    for (let corner = 0; corner < 3; corner += 1) {
      const start = corners[corner]!;
      const end = corners[(corner + 1) % 3]!;
      const key = [start, end]
        .map(({ x, y, z }) => `${x},${y},${z}`)
        .sort()
        .join('|');
      const edge = edges.get(key) ?? {
        start: [start.x, start.y, start.z],
        end: [end.x, end.y, end.z],
        normals: [],
      };
      edge.normals.push(normal);
      edges.set(key, edge);
    }
  }
  return edges;
}

/** Two triangles in one plane on an edge make it a face interior. */
function isHullEdge({ normals }: HullEdge): boolean {
  return normals.length === 2 && vector3Dot(normals[0]!, normals[1]!) < COPLANAR_NORMAL_DOT;
}

// A builder triangulates each polygon face, so an edge between coplanar triangles is no hull edge.
function solidHullLines(triangles: ArrayLike<number>): Float32Array {
  const lines: number[] = [];
  for (const edge of edgesOfTriangles(triangles).values()) {
    if (isHullEdge(edge)) lines.push(...edge.start, ...edge.end);
  }
  return Float32Array.from(lines);
}

function tuple({ x, y, z }: Vector3): [number, number, number] {
  return [x, y, z];
}

/** The finite points once each: a builder throws on a repeated or non-finite point. */
function distinctFinitePoints(points: Float32Array): Float32Array {
  const seen = new Set<string>();
  const kept: number[] = [];
  for (let index = 0; index < points.length / FLOATS_PER_VERTEX; index += 1) {
    const point = tuple(vertexAt(points, index));
    const key = point.join(',');
    if (!point.every(Number.isFinite) || seen.has(key)) continue;
    seen.add(key);
    kept.push(...point);
  }
  return Float32Array.from(kept);
}

/** Builds the hull of `points` as flat non-indexed triangles, which is what three's ConvexGeometry gives. */
export type HullBuilder = new (points: THREE.Vector3[]) => THREE.BufferGeometry;

function hullTriangles(points: Float32Array, Builder: HullBuilder): ArrayLike<number> {
  const vectors: THREE.Vector3[] = [];
  for (let index = 0; index < points.length / FLOATS_PER_VERTEX; index += 1) {
    vectors.push(new THREE.Vector3(...tuple(vertexAt(points, index))));
  }
  const hull = new Builder(vectors);
  const triangles = hull.getAttribute('position').array;
  hull.dispose();
  return triangles;
}

/** `triangles` with each front turned from counter-clockwise, as a builder winds it, to clockwise. */
function clockwise(triangles: ArrayLike<number>): Float32Array {
  const turned = Float32Array.from(triangles);
  for (let first = 0; first < turned.length; first += FLOATS_PER_TRIANGLE) {
    const second = first + FLOATS_PER_VERTEX;
    for (let axis = 0; axis < FLOATS_PER_VERTEX; axis += 1) {
      turned[second + axis] = triangles[second + FLOATS_PER_VERTEX + axis]!;
      turned[second + FLOATS_PER_VERTEX + axis] = triangles[second + axis]!;
    }
  }
  return turned;
}

// convex_polygon_shape_3d.cpp:36-93
/** The debug mesh of the hull of `points`, built through `Builder`. Empty for fewer than two points. */
export function convexDebugMesh(points: Float32Array, Builder: HullBuilder): ConvexDebugMesh {
  const distinct = distinctFinitePoints(points);
  const flat = flatHullMesh(distinct);
  if (flat) return flat;
  const triangles = hullTriangles(distinct, Builder);
  return { lines: solidHullLines(triangles), faces: clockwise(triangles) };
}
