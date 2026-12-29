/*
 * Ported from Clipper2 (thirdparty/clipper2 in Godot 4.6.3), Copyright (c) 2010-2025 Angus Johnson,
 * under the Boost Software License 1.0. See THIRD-PARTY-NOTICES.md.
 */

import { vector2Equals } from '../vector.js';
import type { GridPoint } from './gridGeometry.js';

/** A corner of an input polygon, in a ring. */
export interface BoundaryVertex {
  point: GridPoint;
  next: BoundaryVertex;
  previous: BoundaryVertex;
  /** Whether the ring turns here from up to down, y down. */
  isLocalMaximum: boolean;
}

/** The corners where a polygon turns from down to up, y down, in the order the sweep meets them. */
// clipper.engine.cpp:611, :786
export function localMinima(polygons: readonly (readonly GridPoint[])[]): BoundaryVertex[] {
  const minima = polygons.flatMap((polygon) => {
    const first = ringOf(polygon);
    return first ? ringMinima(first) : [];
  });
  return minima.sort((a, b) => b.point.y - a.point.y || a.point.x - b.point.x);
}

/** The first vertex of the ring, or null for a polygon of fewer than three corners. */
function ringOf(polygon: readonly GridPoint[]): BoundaryVertex | null {
  const corners = polygon.filter((point, i) => i === 0 || !vector2Equals(point, polygon[i - 1]!));
  const cornerCount = corners.length;
  if (cornerCount > 1 && vector2Equals(corners[0]!, corners[cornerCount - 1]!)) corners.pop();
  // The count holds the closing corner, so a closed line is a polygon of no area.
  if (cornerCount < 3) return null;

  const vertices = corners.map((point) => ({ point, isLocalMaximum: false }) as BoundaryVertex);
  vertices.forEach((vertex, i) => {
    vertex.next = vertices[(i + 1) % vertices.length]!;
    vertex.previous = vertices[(i + vertices.length - 1) % vertices.length]!;
  });
  return vertices[0]!;
}

/** The minima of the ring in ring order. Marks its maxima. None for a flat ring. */
function ringMinima(first: BoundaryVertex): BoundaryVertex[] {
  let previous = first.previous;
  while (previous !== first && previous.point.y === first.point.y) previous = previous.previous;
  if (previous === first) return [];

  const startsUp = previous.point.y > first.point.y;
  const minima: BoundaryVertex[] = [];
  let isGoingUp = startsUp;
  previous = first;
  for (let vertex = first.next; vertex !== first; vertex = vertex.next) {
    if (vertex.point.y > previous.point.y && isGoingUp) {
      previous.isLocalMaximum = true;
      isGoingUp = false;
    } else if (vertex.point.y < previous.point.y && !isGoingUp) {
      minima.push(previous);
      isGoingUp = true;
    }
    previous = vertex;
  }
  if (isGoingUp !== startsUp) {
    if (startsUp) minima.push(previous);
    else previous.isLocalMaximum = true;
  }
  return minima;
}
