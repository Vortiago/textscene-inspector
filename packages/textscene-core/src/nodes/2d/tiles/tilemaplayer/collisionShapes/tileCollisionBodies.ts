import { mergeManyPolygons } from '../../../../../godot/math/clipper/mergeManyPolygons.js';
import { decomposeManyPolygonsInConvex } from '../../../../../godot/math/convexDecomposition.js';
import { storedReal, storedVector2 } from '../../../../../godot/math/real.js';
import type { Vector2 } from '../../../../../godot/math/vector.js';
import {
  TILE_TRANSFORM_FLIP_H,
  TILE_TRANSFORM_FLIP_V,
  TILE_TRANSFORM_TRANSPOSE,
} from '../../../../../godot/scene/tileSet.js';
import { drawableCells, type DrawableCell } from '../../../../../resources/tileset/drawableCell';
import { mapToLocalPx } from '../../../../../resources/tileset/tilePlacement';
import type { TileCollisionPolygon, TileGrid, TileSetModel } from '../../../../../resources/tileset/types';
import type { PlacedCell } from '../../shared/tileData';

export type ConvexPiece = readonly Vector2[];

/** The physics bodies of one square of `physics_quadrant_size` cells. */
export interface TileCollisionQuadrant {
  readonly coords: Vector2;
  /** Where the pieces are relative to, in the frame of the layer. */
  readonly origin: Vector2;
  /** The convex pieces of each body that has one, in the order Godot makes the bodies. */
  readonly bodies: readonly (readonly ConvexPiece[])[];
}

/** The physics bodies of the layer's cells, one entry for each quadrant that holds a tile. */
// tile_map_layer.cpp:751
export function tileCollisionQuadrants(
  model: TileSetModel,
  cells: readonly PlacedCell[],
  quadrantSize: number
): TileCollisionQuadrant[] {
  const convexPiecesOf = convexPiecesCache();
  return quadrantsOf(drawableCells(model, cells), quadrantSize).map(({ coords, cells }) => {
    const origin = localPosition(model, coords);
    const bodies = bodiesOf(model, cells, origin, convexPiecesOf).map(mergedPieces);
    return { coords, origin, bodies: bodies.filter((pieces) => pieces.length > 0) };
  });
}

interface QuadrantCells {
  coords: Vector2;
  cells: DrawableCell[];
}

function quadrantsOf(cells: readonly DrawableCell[], quadrantSize: number): QuadrantCells[] {
  const quadrants = new Map<string, QuadrantCells>();
  for (const cell of cells) {
    const coords = {
      x: Math.floor(cell.coords.x / quadrantSize),
      y: Math.floor(cell.coords.y / quadrantSize),
    };
    const key = `${coords.x},${coords.y}`;
    const quadrant = quadrants.get(key);
    if (quadrant) quadrant.cells.push(cell);
    else quadrants.set(key, { coords, cells: [cell] });
  }
  return [...quadrants.values()];
}

/** The convex polygons of each body, before the merge. */
function bodiesOf(
  model: TileSetModel,
  cells: readonly DrawableCell[],
  origin: Vector2,
  convexPiecesOf: (polygon: TileCollisionPolygon) => readonly ConvexPiece[]
): ConvexPiece[][] {
  const bodies = new Map<string, ConvexPiece[]>();
  // self_list.h:45
  const lastCellFirst = [...cells].reverse();
  for (const physicsLayer of physicsLayersOf(cells, model.physicsLayerCount)) {
    for (const cell of lastCellFirst) {
      const position = localPosition(model, cell.coords);
      for (const polygon of cell.tileData.collisionPolygons) {
        if (polygon.physicsLayer !== physicsLayer) continue;
        const key = bodyKey(polygon, position.y);
        let body = bodies.get(key);
        if (!body) bodies.set(key, (body = []));
        for (const piece of convexPiecesOf(polygon)) {
          body.push(placedPiece(piece, cell.alternativeId, position, origin));
        }
      }
    }
  }
  return [...bodies.values()];
}

function physicsLayersOf(cells: readonly DrawableCell[], layerCount: number): number[] {
  const layers = new Set(
    cells.flatMap(({ tileData }) => tileData.collisionPolygons.map((p) => p.physicsLayer))
  );
  return [...layers].filter((layer) => layer < layerCount).sort((a, b) => a - b);
}

// tile_map_layer.h:275
function bodyKey(polygon: TileCollisionPolygon, cellY: number): string {
  const { physicsLayer, linearVelocity, angularVelocity, isOneWay, oneWayMargin } = polygon;
  const rowY = isOneWay ? Math.trunc(cellY) : 'any row';
  return [physicsLayer, linearVelocity.x, linearVelocity.y, angularVelocity, oneWayMargin, rowY].join();
}

function mergedPieces(polygons: readonly ConvexPiece[]): ConvexPiece[] {
  const { outlines, holes } = mergeManyPolygons(polygons);
  return decomposeManyPolygonsInConvex(outlines, holes);
}

function convexPiecesCache(): (polygon: TileCollisionPolygon) => readonly ConvexPiece[] {
  const piecesByPolygon = new Map<TileCollisionPolygon, readonly ConvexPiece[]>();
  return (polygon) => {
    let pieces = piecesByPolygon.get(polygon);
    if (!pieces) {
      pieces = polygon.points.length > 0 ? decomposeManyPolygonsInConvex([polygon.points], []) : [];
      piecesByPolygon.set(polygon, pieces);
    }
    return pieces;
  };
}

/** `piece` under the cell's transform, at the cell's `position`, relative to `origin`. */
// tile_set.cpp:6672
function placedPiece(
  piece: ConvexPiece,
  alternativeId: number,
  position: Vector2,
  origin: Vector2
): ConvexPiece {
  const signX = alternativeId & TILE_TRANSFORM_FLIP_H ? -1 : 1;
  const signY = alternativeId & TILE_TRANSFORM_FLIP_V ? -1 : 1;
  const isTransposed = (alternativeId & TILE_TRANSFORM_TRANSPOSE) !== 0;
  return piece.map(({ x, y }) => ({
    x: storedReal(storedReal((isTransposed ? y : x) * signX + position.x) - origin.x),
    y: storedReal(storedReal((isTransposed ? x : y) * signY + position.y) - origin.y),
  }));
}

const localPosition = (grid: TileGrid, coords: Vector2): Vector2 => storedVector2(mapToLocalPx(grid, coords));
