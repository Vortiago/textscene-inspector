/*
 * Ported from Clipper2 (thirdparty/clipper2 in Godot 4.6.3), Copyright (c) 2010-2025 Angus Johnson,
 * under the Boost Software License 1.0. See THIRD-PARTY-NOTICES.md.
 *
 * Portions ported from Godot Engine (MIT).
 * Copyright (c) 2014-present Godot Engine contributors.
 * Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 */

import { spendGeometryWork } from '../geometryWork.js';
import { round } from '../math.js';
import { signedPolygonArea } from '../polygonArea.js';
import { storedVector2 } from '../real.js';
import type { Vector2 } from '../vector.js';
import { simplifyPath } from './simplifyPath.js';
import { unionNonZero } from './unionSweep.js';

/** Steps of the integer grid for each pixel: the power of two above two decimal places. */
// clipper.engine.h:534
const GRID_SCALE = 128;

// clipper.core.h:68
const LARGEST_GRID_COORDINATE = 2 ** 61;

const SIMPLIFY_EPSILON = 0.01;

/** The steps a corner costs: the union builds a grid point, a vertex and an edge for each. */
const CORNER_STEPS = 32;

/** The union of the polygons: its outlines, and the holes in them. Nothing for a coordinate off the grid. */
// core/math/geometry_2d.cpp:42
export function mergeManyPolygons(polygons: readonly (readonly Vector2[])[]): {
  outlines: Vector2[][];
  holes: Vector2[][];
} {
  const outlines: Vector2[][] = [];
  const holes: Vector2[][] = [];
  const gridPolygons = polygons.map(toGrid);
  if (!gridPolygons.flat().every(isOnGrid)) return { outlines, holes };
  for (const gridPath of unionNonZero(gridPolygons)) {
    const fullPath = gridPath.map(({ x, y }) => ({ x: x / GRID_SCALE, y: y / GRID_SCALE }));
    const path = simplifyPath(fullPath, SIMPLIFY_EPSILON);
    const isOutline = signedPolygonArea(path) >= 0;
    (isOutline ? outlines : holes).push(path.map(storedVector2));
  }
  return { outlines, holes };
}

const toGrid = (polygon: readonly Vector2[]): Vector2[] => {
  spendGeometryWork(polygon.length * CORNER_STEPS);
  return polygon.map(({ x, y }) => ({ x: toGridUnit(x), y: toGridUnit(y) }));
};

// The sum turns -0 into 0.
const toGridUnit = (value: number): number => round(Math.fround(value) * GRID_SCALE) + 0;

const isOnGrid = ({ x, y }: Vector2): boolean =>
  Math.abs(x) <= LARGEST_GRID_COORDINATE && Math.abs(y) <= LARGEST_GRID_COORDINATE;
