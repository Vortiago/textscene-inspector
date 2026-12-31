import * as THREE from 'three';
import { vector3At, vector3Count, vector3sFlat } from '../../../resources/shapes/packedElements';
import { flatHullMesh, type ConvexDebugMesh } from './flatHull';

/** An angle under 0.1 degrees, which float rounding in a coplanar triangulation stays within. */
const COPLANAR_NORMAL_DOT = 1 - 1e-6;

/** The two ends of each edge between two faces of a closed hull, from the corners of its triangles. */
function hullEdges(corners: readonly THREE.Vector3[]): THREE.Vector3[] {
  const edges: THREE.Vector3[] = [];
  const normalByEdge = new Map<string, THREE.Vector3>();
  for (let first = 0; first < corners.length; first += 3) {
    const triangle = corners.slice(first, first + 3);
    const normal = THREE.Triangle.getNormal(triangle[0]!, triangle[1]!, triangle[2]!, new THREE.Vector3());
    triangle.forEach((start, corner) => {
      const end = triangle[(corner + 1) % 3]!;
      // The triangle on the other side of the edge winds it the other way.
      const across = normalByEdge.get([...end, ...start].join());
      if (across && across.dot(normal) < COPLANAR_NORMAL_DOT) edges.push(start, end);
      normalByEdge.set([...start, ...end].join(), normal);
    });
  }
  return edges;
}

/** The finite points once each: a builder throws on a repeated or non-finite point. */
function distinctFinitePoints(points: Float32Array): THREE.Vector3[] {
  const kept = new Map<string, THREE.Vector3>();
  for (let index = 0; index < vector3Count(points); index += 1) {
    const { x, y, z } = vector3At(points, index);
    const key = [x, y, z].join();
    if ([x, y, z].every(Number.isFinite) && !kept.has(key)) kept.set(key, new THREE.Vector3(x, y, z));
  }
  return [...kept.values()];
}

/** Builds the hull of `points` as flat non-indexed triangles, which is what three's ConvexGeometry gives. */
export type HullBuilder = new (points: THREE.Vector3[]) => THREE.BufferGeometry;

/** The corners of the hull's triangles, counter-clockwise. */
function hullCorners(points: THREE.Vector3[], Builder: HullBuilder): THREE.Vector3[] {
  const hull = new Builder(points);
  const positions = hull.getAttribute('position');
  hull.dispose();
  return Array.from({ length: positions.count }, (_, index) =>
    new THREE.Vector3().fromBufferAttribute(positions, index)
  );
}

// convex_polygon_shape_3d.cpp:36-93
/** The debug mesh of the hull of `points`, built through `Builder`. Empty for fewer than two points. */
export function convexDebugMesh(points: Float32Array, Builder: HullBuilder): ConvexDebugMesh {
  const distinct = distinctFinitePoints(points);
  const flat = flatHullMesh(distinct);
  if (flat) return flat;
  const corners = hullCorners(distinct, Builder);
  // In reverse, each triangle winds clockwise.
  return { lines: vector3sFlat(hullEdges(corners)), faces: vector3sFlat(corners.reverse()) };
}
