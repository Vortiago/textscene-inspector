/**
 * Portions ported from Godot Engine (MIT), which ships polypartition.
 * Copyright (c) 2011-2021 Ivan Fratric and contributors.
 * See THIRD-PARTY-NOTICES.md.
 */

import { spendGeometryWork } from './geometryWork.js';
import {
  normalizedVector2,
  vector2Cross,
  vector2Dot,
  vector2Equals,
  vector2Sub,
  type Vector2,
} from './vector.js';

/** A polygon, and whether it bounds a hole in the polygon that holds it. */
export interface PartitionPolygon {
  points: readonly Vector2[];
  isHole: boolean;
}

type Polygon = readonly Vector2[];
type Triangle = readonly [Vector2, Vector2, Vector2];

/** Twice the signed area. Each term is float32, which decides the sign of a sliver. */
// polypartition.cpp:88
export const doubledArea = (polygon: Polygon): number =>
  polygon.reduce((sum, point, i) => sum + vector2Cross(point, polygon[(i + 1) % polygon.length]!), 0);

const f = Math.fround;

/** Inline, since the ear test calls it for each corner and point, and `vector2Sub` allocates a vector. */
const turn = (p1: Vector2, p2: Vector2, p3: Vector2): number =>
  f(f(f(p2.x - p1.x) * f(p3.y - p1.y)) - f(f(p2.y - p1.y) * f(p3.x - p1.x)));

const isConvex = (p1: Vector2, p2: Vector2, p3: Vector2): boolean => turn(p1, p2, p3) > 0;

const isReflex = (p1: Vector2, p2: Vector2, p3: Vector2): boolean => turn(p1, p2, p3) < 0;

function isInside(p1: Vector2, p2: Vector2, p3: Vector2, p: Vector2): boolean {
  return !isConvex(p1, p, p2) && !isConvex(p2, p, p3) && !isConvex(p3, p, p1);
}

function inCone(p1: Vector2, p2: Vector2, p3: Vector2, p: Vector2): boolean {
  if (isConvex(p1, p2, p3)) return isConvex(p1, p2, p) && isConvex(p2, p3, p);
  return isConvex(p1, p2, p) || isConvex(p2, p3, p);
}

/** Not `vector2DistanceTo`: it squares and adds in `tppl_float`, a double. */
// polypartition.cpp:134
function distance(p1: Vector2, p2: Vector2): number {
  const { x, y } = vector2Sub(p2, p1);
  return Math.sqrt(x * x + y * y);
}

const wrapped = (polygon: Polygon, index: number): Vector2 =>
  polygon[(index + polygon.length) % polygon.length]!;

/** Whether the segments cross. Segments that share an end point do not. */
function intersects(p11: Vector2, p12: Vector2, p21: Vector2, p22: Vector2): boolean {
  if (
    vector2Equals(p11, p21) ||
    vector2Equals(p11, p22) ||
    vector2Equals(p12, p21) ||
    vector2Equals(p12, p22)
  ) {
    return false;
  }
  return !areSameSide(p11, p12, p21, p22) && !areSameSide(p21, p22, p11, p12);
}

/** Whether both points lie on one side of the line. A point on the line lies on neither. */
const areSameSide = (lineStart: Vector2, lineEnd: Vector2, a: Vector2, b: Vector2): boolean =>
  turn(lineStart, a, lineEnd) * turn(lineStart, b, lineEnd) > 0;

type Edge = readonly [from: Vector2, to: Vector2];

/** The first edge of `polygon` that the segment crosses, or null for none. */
function crossedEdge(from: Vector2, to: Vector2, polygon: Polygon): Edge | null {
  let start = polygon[polygon.length - 1]!;
  let startSide = turn(from, start, to);
  for (const end of polygon) {
    spendGeometryWork(1);
    const endSide = turn(from, end, to);
    if (!(startSide * endSide > 0) && intersects(from, to, start, end)) return [start, end];
    start = end;
    startSide = endSide;
  }
  return null;
}

/** The steps an entry costs in a sort. */
const SORT_STEPS = 16;

/** The corner `index` of `polygon`. */
interface PolygonPoint {
  polygon: PartitionPolygon;
  index: number;
}

/** The first point with the largest x among the holes, or null for no hole. */
function rightmostHolePoint(polygons: readonly PartitionPolygon[]): PolygonPoint | null {
  let best: PolygonPoint | null = null;
  let bestX = -Infinity;
  for (const polygon of polygons) {
    spendGeometryWork(1);
    if (!polygon.isHole) continue;
    spendGeometryWork(polygon.points.length);
    for (let index = 0; index < polygon.points.length; index++) {
      const { x } = polygon.points[index]!;
      if (best === null || x > bestX) {
        best = { polygon, index };
        bestX = x;
      }
    }
  }
  return best;
}

interface BridgeEnd extends PolygonPoint {
  point: Vector2;
  /** The x of the normalised direction from the hole's point. */
  directionX: number;
}

/** The points right of `holePoint` whose corner opens towards it. */
function bridgeEnds(outlines: readonly PartitionPolygon[], holePoint: Vector2): BridgeEnd[] {
  const ends: BridgeEnd[] = [];
  for (const polygon of outlines) {
    const { points } = polygon;
    for (let index = 0; index < points.length; index++) {
      spendGeometryWork(1);
      const point = points[index]!;
      if (point.x <= holePoint.x) continue;
      if (!inCone(wrapped(points, index - 1), point, wrapped(points, index + 1), holePoint)) continue;
      const directionX = normalizedVector2(vector2Sub(point, holePoint)).x;
      ends.push({ polygon, index, point, directionX });
    }
  }
  return ends;
}

/** The point `holePoint` sees with the largest x in its direction, the last of equals, or null for none. */
function visiblePolygonPoint(polygons: readonly PartitionPolygon[], holePoint: Vector2): PolygonPoint | null {
  const outlines = polygons.filter((polygon) => !polygon.isHole);
  // Godot tests the points in list order. The best first ends the search at the first one in sight.
  const ends = bridgeEnds(outlines, holePoint).reverse();
  spendGeometryWork(ends.length * SORT_STEPS);
  ends.sort((a, b) => b.directionX - a.directionX);

  let blocker: Edge | null = null;
  for (const end of ends) {
    spendGeometryWork(1);
    // One edge often hides many points that follow each other in this order.
    if (blocker && intersects(holePoint, end.point, ...blocker)) continue;
    blocker = firstBlocker(holePoint, end.point, outlines);
    if (!blocker) return end;
  }
  return null;
}

function firstBlocker(from: Vector2, to: Vector2, outlines: readonly PartitionPolygon[]): Edge | null {
  for (const { points } of outlines) {
    spendGeometryWork(1);
    const edge = crossedEdge(from, to, points);
    if (edge) return edge;
  }
  return null;
}

/** The polygon with `hole` stitched in along the bridge from `bridge` to the hole's point `holeIndex`. */
function stitchHole(
  bridge: PolygonPoint,
  { polygon: hole, index: holeIndex }: PolygonPoint
): PartitionPolygon {
  const outer = bridge.polygon.points;
  const holePoints = hole.points;
  spendGeometryWork(outer.length + holePoints.length);
  return {
    isHole: false,
    points: [
      ...outer.slice(0, bridge.index + 1),
      ...Array.from({ length: holePoints.length + 1 }, (_v, i) => wrapped(holePoints, i + holeIndex)),
      ...outer.slice(bridge.index),
    ],
  };
}

/** `TPPLPartition::RemoveHoles`: each hole merged into the polygon it sees, rightmost first. */
function removeHoles(inputs: readonly PartitionPolygon[]): Polygon[] | null {
  let polygons = inputs;
  for (let hole = rightmostHolePoint(polygons); hole; hole = rightmostHolePoint(polygons)) {
    const holePoint = hole.polygon.points[hole.index]!;
    const bridge = visiblePolygonPoint(polygons, holePoint);
    if (!bridge) return null;
    polygons = [
      ...polygons.filter((polygon) => polygon !== hole.polygon && polygon !== bridge.polygon),
      stitchHole(bridge, hole),
    ];
  }
  return polygons.map((polygon) => polygon.points);
}

interface EarVertex {
  point: Vector2;
  previous: number;
  next: number;
  isActive: boolean;
  isEar: boolean;
  angle: number;
}

/** The dot product of the unit directions from `from` to `a` and to `b`. */
function directionDot(from: Vector2, a: Vector2, b: Vector2): number {
  return vector2Dot(normalizedVector2(vector2Sub(a, from)), normalizedVector2(vector2Sub(b, from)));
}

/** Whether no point of `vertices` but the corners of the triangle lies inside it, removed corners included. */
function isTriangleEmpty(
  vertices: readonly EarVertex[],
  before: Vector2,
  corner: Vector2,
  after: Vector2
): boolean {
  spendGeometryWork(vertices.length);
  for (const { point } of vertices) {
    // The corners are inside too. Few points are, so the test for a corner comes last.
    if (!isInside(before, corner, after, point)) continue;
    if (vector2Equals(point, corner) || vector2Equals(point, before) || vector2Equals(point, after)) continue;
    return false;
  }
  return true;
}

/** `TPPLPartition::UpdateVertex`. */
function updateEarVertex(vertices: EarVertex[], index: number): void {
  const vertex = vertices[index]!;
  const before = vertices[vertex.previous]!.point;
  const after = vertices[vertex.next]!.point;
  vertex.angle = directionDot(vertex.point, before, after);
  vertex.isEar =
    isConvex(before, vertex.point, after) && isTriangleEmpty(vertices, before, vertex.point, after);
}

function earVerticesOf(polygon: Polygon): EarVertex[] {
  const count = polygon.length;
  const vertices = polygon.map((point, i): EarVertex => ({
    point,
    previous: (i + count - 1) % count,
    next: (i + 1) % count,
    isActive: true,
    isEar: false,
    angle: 0,
  }));
  vertices.forEach((_vertex, i) => updateEarVertex(vertices, i));
  return vertices;
}

/** The active ear with the largest angle value, the first of equals, or -1 for none. */
function mostExtrudedEar(vertices: readonly EarVertex[]): number {
  let best = -1;
  spendGeometryWork(vertices.length);
  vertices.forEach((vertex, i) => {
    if (vertex.isActive && vertex.isEar && (best < 0 || vertex.angle > vertices[best]!.angle)) best = i;
  });
  return best;
}

/** `TPPLPartition::Triangulate_EC`: clip the most extruded ear until a triangle is left. */
function triangulateByEars(polygon: Polygon): Triangle[] | null {
  if (polygon.length < 3) return null;
  if (polygon.length === 3) return [[polygon[0]!, polygon[1]!, polygon[2]!]];

  const vertices = earVerticesOf(polygon);
  const triangles: Triangle[] = [];
  for (let clipped = 0; clipped < polygon.length - 3; clipped++) {
    const earIndex = mostExtrudedEar(vertices);
    if (earIndex < 0) return null;
    const ear = vertices[earIndex]!;
    triangles.push([vertices[ear.previous]!.point, ear.point, vertices[ear.next]!.point]);
    ear.isActive = false;
    vertices[ear.previous]!.next = ear.next;
    vertices[ear.next]!.previous = ear.previous;
    if (clipped === polygon.length - 4) break;
    updateEarVertex(vertices, ear.previous);
    updateEarVertex(vertices, ear.next);
  }
  const last = vertices.find((vertex) => vertex.isActive)!;
  triangles.push([vertices[last.previous]!.point, last.point, vertices[last.next]!.point]);
  return triangles;
}

/** The union of two polygons across their shared edge, or null where the union has a reflex corner there. */
function mergeAcrossEdge(polygon: Polygon, other: Polygon, first: number, second: number): Vector2[] | null {
  const secondNext = (second + 1) % other.length;
  const firstNext = (first + 1) % polygon.length;
  if (!isConvex(wrapped(polygon, first - 1), polygon[first]!, wrapped(other, secondNext + 1))) return null;
  if (!isConvex(wrapped(other, second - 1), polygon[firstNext]!, wrapped(polygon, firstNext + 1)))
    return null;

  spendGeometryWork(polygon.length + other.length);
  const merged: Vector2[] = [];
  for (let j = firstNext; j !== first; j = (j + 1) % polygon.length) merged.push(polygon[j]!);
  for (let j = secondNext; j !== second; j = (j + 1) % other.length) merged.push(other[j]!);
  return merged;
}

function hasReflexCorner(polygon: Polygon): boolean {
  return polygon.some((point, i) => isReflex(wrapped(polygon, i - 1), point, wrapped(polygon, i + 1)));
}

/** `TPPLPartition::ConvexPartition_HM` on one polygon: merge the ear-clipped triangles while they stay convex. */
function convexPartitionOne(polygon: Polygon): Polygon[] | null {
  if (polygon.length < 3) return null;
  if (!hasReflexCorner(polygon)) return [polygon];

  const pieces: Polygon[] | null = triangulateByEars(polygon);
  if (!pieces) return null;
  for (let a = 0; a < pieces.length; a++) {
    for (let i = 0; i < pieces[a]!.length; i++) {
      const merge = mergeWithLaterPiece(pieces, a, i);
      if (!merge) continue;
      pieces[a] = merge.polygon;
      pieces.splice(merge.otherIndex, 1);
      i = -1;
    }
  }
  return pieces;
}

/** Piece `a` merged with the first later piece that shares `edge`. Null for none, or for a concave union. */
function mergeWithLaterPiece(
  pieces: readonly Polygon[],
  a: number,
  edge: number
): { polygon: Vector2[]; otherIndex: number } | null {
  const polygon = pieces[a]!;
  const start = polygon[edge]!;
  const end = wrapped(polygon, edge + 1);
  spendGeometryWork(pieces.length - a);
  for (let b = a + 1; b < pieces.length; b++) {
    const second = edgeIndex(pieces[b]!, end, start);
    if (second === null) continue;
    // The first later piece that has the edge decides, whether or not the merge keeps convexity.
    const polygonMerged = mergeAcrossEdge(polygon, pieces[b]!, edge, second);
    return polygonMerged && { polygon: polygonMerged, otherIndex: b };
  }
  return null;
}

/** The index of the corner where the edge from `start` to `end` starts, or null for no such edge. */
function edgeIndex(polygon: Polygon, start: Vector2, end: Vector2): number | null {
  for (let i = 0; i < polygon.length; i++) {
    if (vector2Equals(start, polygon[i]!) && vector2Equals(end, wrapped(polygon, i + 1))) return i;
  }
  return null;
}

/** `TPPLPartition::ConvexPartition_HM`: holes removed, then each polygon cut into convex pieces. */
export function convexPartition(inputs: readonly PartitionPolygon[]): Polygon[] | null {
  const polygons = removeHoles(inputs);
  if (!polygons) return null;
  const pieces: Polygon[] = [];
  for (const polygon of polygons) {
    const parts = convexPartitionOne(polygon);
    if (!parts) return null;
    pieces.push(...parts);
  }
  return pieces;
}

/**
 * The state of each pair of corners `(i, j)` with `i < j`, at index `j * count + i`: whether the pair
 * sees each other, the weight of the cheapest triangulation between them, and its apex.
 */
interface DiagonalStates {
  count: number;
  isVisible: Uint8Array;
  weight: Float64Array;
  bestVertex: Int32Array;
}

/** Whether the diagonal from corner `i` to corner `j` lies inside the polygon and crosses no edge. */
function isDiagonal(polygon: Polygon, i: number, j: number): boolean {
  const from = polygon[i]!;
  const to = polygon[j]!;
  return (
    inCone(wrapped(polygon, i - 1), from, wrapped(polygon, i + 1), to) &&
    inCone(wrapped(polygon, j - 1), to, wrapped(polygon, j + 1), from) &&
    !crossedEdge(from, to, polygon)
  );
}

function diagonalStates(polygon: Polygon): DiagonalStates {
  const count = polygon.length;
  const states: DiagonalStates = {
    count,
    isVisible: new Uint8Array(count * count).fill(1),
    weight: new Float64Array(count * count),
    bestVertex: new Int32Array(count * count).fill(-1),
  };
  for (let i = 0; i < count - 1; i++) {
    // eslint-disable-next-line work/nested-loop-spends-work -- no budget: only TextMesh calls it, on a convex piece of a glyph
    for (let j = i + 2; j < count; j++) {
      states.isVisible[j * count + i] = isDiagonal(polygon, i, j) ? 1 : 0;
    }
  }
  // The loop reaches the pair of the first and last corners, which are neighbours, not a diagonal.
  states.isVisible[(count - 1) * count] = 1;
  return states;
}

/** The distance between each pair of corners `(i, j)` with `i < j`, at index `j * count + i`. */
function cornerDistances(polygon: Polygon): Float64Array {
  const count = polygon.length;
  const distances = new Float64Array(count * count);
  for (let i = 0; i < count - 1; i++) {
    // eslint-disable-next-line work/nested-loop-spends-work -- no budget: only TextMesh calls it, on a convex piece of a glyph
    for (let j = i + 1; j < count; j++) {
      distances[j * count + i] = distance(polygon[i]!, polygon[j]!);
    }
  }
  return distances;
}

/** Fills the weight and apex of each pair with the cheapest apex between its corners; false where none is visible. */
function weighDiagonals(polygon: Polygon, states: DiagonalStates): boolean {
  const { count, isVisible, weight, bestVertex } = states;
  const distances = cornerDistances(polygon);
  for (let gap = 2; gap < count; gap++) {
    for (let i = 0; i < count - gap; i++) {
      const j = i + gap;
      if (!isVisible[j * count + i]) continue;
      let best = -1;
      let minWeight = 0;
      for (let k = i + 1; k < j; k++) {
        if (!isVisible[k * count + i] || !isVisible[j * count + k]) continue;
        const left = k <= i + 1 ? 0 : distances[k * count + i]!;
        const right = j <= k + 1 ? 0 : distances[j * count + k]!;
        const total = weight[k * count + i]! + weight[j * count + k]! + left + right;
        if (best === -1 || total < minWeight) {
          best = k;
          minWeight = total;
        }
      }
      if (best === -1) return false;
      bestVertex[j * count + i] = best;
      weight[j * count + i] = minWeight;
    }
  }
  return true;
}

/** `TPPLPartition::Triangulate_OPT`: the minimum-weight triangulation of a polygon, by dynamic programming. */
export function triangulateMinimumWeight(polygon: Polygon): Triangle[] | null {
  if (polygon.length < 3) return null;
  const states = diagonalStates(polygon);
  if (!weighDiagonals(polygon, states)) return null;

  const triangles: Triangle[] = [];
  const diagonals: [number, number][] = [[0, polygon.length - 1]];
  for (const [from, to] of diagonals) {
    const apex = states.bestVertex[to * states.count + from]!;
    if (apex === -1) return null;
    triangles.push([polygon[from]!, polygon[apex]!, polygon[to]!]);
    if (apex > from + 1) diagonals.push([from, apex]);
    if (to > apex + 1) diagonals.push([apex, to]);
  }
  return triangles;
}
