import { mergeManyPolygons } from '../../../../../godot/math/clipper/mergeManyPolygons.js';
import { decomposeManyPolygonsInConvex } from '../../../../../godot/math/convexDecomposition.js';
import { storedVector2 } from '../../../../../godot/math/real.js';
import { vector2Add, vector2Sub, type Vector2 } from '../../../../../godot/math/vector.js';
import { drawableCells, type DrawableCell } from '../../../../../resources/tileset/drawableCell';
import { groupedByQuadrant } from '../../../../../resources/tileset/groupedByQuadrant';
import { transformedTilePoint } from '../../../../../resources/tileset/transformedTilePoint';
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
  const quadrants = groupedByQuadrant(drawableCells(model, cells), ({ coords }) => coords, quadrantSize);
  return quadrants.map(({ coords, items: quadrantCells }) => {
    const origin = localPosition(model, coords);
    const bodies = bodiesOf(model, quadrantCells, origin, convexPiecesOf).map(mergedPieces);
    return { coords, origin, bodies: bodies.filter((pieces) => pieces.length > 0) };
  });
}

/** The convex polygons of each body, before the merge. */
function bodiesOf(
  model: TileSetModel,
  cells: readonly DrawableCell[],
  origin: Vector2,
  convexPiecesOf: (polygon: TileCollisionPolygon) => readonly ConvexPiece[]
): ConvexPiece[][] {
  const bodies = new Map<string, ConvexPiece[]>();
  for (const { cell, polygon } of polygonsByLayer(cells, model.physicsLayerCount)) {
    const position = localPosition(model, cell.coords);
    const key = bodyKey(polygon, position.y);
    let body = bodies.get(key);
    if (!body) bodies.set(key, (body = []));
    for (const piece of convexPiecesOf(polygon)) {
      body.push(placedPiece(piece, cell.alternativeId, position, origin));
    }
  }
  return [...bodies.values()];
}

interface CellPolygon {
  readonly cell: DrawableCell;
  readonly polygon: TileCollisionPolygon;
}

/** By physics layer, then the last cell first. It sorts once: a file can declare thousands of layers. */
// self_list.h:45
function polygonsByLayer(cells: readonly DrawableCell[], layerCount: number): CellPolygon[] {
  return [...cells]
    .reverse()
    .flatMap((cell) => cell.tileData.collisionPolygons.map((polygon) => ({ cell, polygon })))
    .filter(({ polygon }) => polygon.physicsLayer < layerCount)
    .sort((a, b) => a.polygon.physicsLayer - b.polygon.physicsLayer);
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
function placedPiece(
  piece: ConvexPiece,
  alternativeId: number,
  position: Vector2,
  origin: Vector2
): ConvexPiece {
  return piece.map((corner) =>
    vector2Sub(vector2Add(transformedTilePoint(corner, alternativeId), position), origin)
  );
}

const localPosition = (grid: TileGrid, coords: Vector2): Vector2 => storedVector2(mapToLocalPx(grid, coords));
