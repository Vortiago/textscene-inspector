import { mergeManyPolygons } from '../../../../../godot/math/clipper/mergeManyPolygons.js';
import { decomposeManyPolygonsInConvex } from '../../../../../godot/math/convexDecomposition.js';
import { GeometryWork, spendGeometryWork } from '../../../../../godot/math/geometryWork.js';
import { storedVector2 } from '../../../../../godot/math/real.js';
import { vector2Add, vector2Sub, type Vector2 } from '../../../../../godot/math/vector.js';
import { drawableCells, type DrawableCell } from '../../../../../resources/tileset/drawableCell';
import { groupedByQuadrant } from '../../../../../resources/tileset/groupedByQuadrant';
import { transformedTilePoint } from '../../../../../resources/tileset/transformedTilePoint';
import { mapToLocalPx } from '../../../../../resources/tileset/tilePlacement';
import type { TileCollisionPolygon, TileGrid, TileSetModel } from '../../../../../resources/tileset/types';
import type { PlacedCell } from '../../shared/tileData';

export type ConvexPiece = readonly Vector2[];

/** Twice a square of 16 by 16 tiles that each have an eight-sided hole. A second is about 2 ** 27 steps. */
const BODY_STEPS_AT_MOST = 2 ** 27;

/** 16 such squares of tiles with holes, or 21 times a layer of 256 by 256 cells with random gaps. */
const LAYER_STEPS_AT_MOST = 2 ** 30;

/** What each cell adds to the limit of its layer, so that a large layer of ordinary tiles stays under it. */
const CELL_STEPS = 2 ** 14;

/** The steps a polygon of a cell costs before the merge: a sort and a key of text. */
const POLYGON_STEPS = 32;

/** The physics bodies of one square of `physics_quadrant_size` cells. */
export interface TileCollisionQuadrant {
  readonly coords: Vector2;
  /** Where the pieces are relative to, in the frame of the layer. */
  readonly origin: Vector2;
  /** The convex pieces of each body that has one, in the order Godot makes the bodies. */
  readonly bodies: readonly (readonly ConvexPiece[])[];
  /** Whether `bodies` leaves out a body that takes too much work. */
  readonly hasRefusedBody: boolean;
}

/** The physics bodies of the layer's cells, one entry for each quadrant that holds a tile. */
// tile_map_layer.cpp:751
export function tileCollisionQuadrants(
  model: TileSetModel,
  cells: readonly PlacedCell[],
  quadrantSize: number
): TileCollisionQuadrant[] {
  const cutter = new BodyCutter(model, cells.length);
  const quadrants = groupedByQuadrant(drawableCells(model, cells), ({ coords }) => coords, quadrantSize);
  return quadrants.map(({ coords, items: quadrantCells }) => {
    const origin = localPosition(model, coords);
    const cut = cutter.bodiesOf(quadrantCells, origin);
    const bodies = cut.filter((pieces) => pieces !== null);
    return {
      coords,
      origin,
      bodies: bodies.filter((pieces) => pieces.length > 0),
      hasRefusedBody: bodies.length < cut.length,
    };
  });
}

/** Cuts the bodies of one layer into convex pieces, against one budget of work. */
class BodyCutter {
  private readonly work: GeometryWork;
  /** Null for a polygon that takes too much work. */
  private readonly piecesByPolygon = new Map<TileCollisionPolygon, readonly ConvexPiece[] | null>();

  constructor(
    private readonly model: TileSetModel,
    cellCount: number
  ) {
    const allRuns = LAYER_STEPS_AT_MOST + cellCount * CELL_STEPS;
    this.work = new GeometryWork({ oneRun: BODY_STEPS_AT_MOST, allRuns });
  }

  /** The pieces of each body of the cells, relative to `origin`. Null for a body that takes too much work. */
  bodiesOf(cells: readonly DrawableCell[], origin: Vector2): (ConvexPiece[] | null)[] {
    const bodies = this.work.tryRun(() => polygonsByBody(this.model, cells));
    return bodies?.map((body) => this.piecesOf(body, origin)) ?? [null];
  }

  private piecesOf(body: readonly CellPolygon[], origin: Vector2): ConvexPiece[] | null {
    if (body.some(({ polygon }) => this.convexPiecesOf(polygon) === null)) return null;
    return this.work.tryRun(() => mergedPieces(this.placedPieces(body, origin)));
  }

  private placedPieces(body: readonly CellPolygon[], origin: Vector2): ConvexPiece[] {
    return body.flatMap(({ cell, polygon }) => {
      const position = localPosition(this.model, cell.coords);
      return this.convexPiecesOf(polygon)!.map((piece) =>
        placedPiece(piece, cell.alternativeId, position, origin)
      );
    });
  }

  private convexPiecesOf(polygon: TileCollisionPolygon): readonly ConvexPiece[] | null {
    let pieces = this.piecesByPolygon.get(polygon);
    if (pieces === undefined) {
      const { points } = polygon;
      const cut = () => (points.length > 0 ? decomposeManyPolygonsInConvex([points], []) : []);
      pieces = this.work.tryRun(cut);
      this.piecesByPolygon.set(polygon, pieces);
    }
    return pieces;
  }
}

/** The polygons of each body, before the merge. */
function polygonsByBody(model: TileSetModel, cells: readonly DrawableCell[]): CellPolygon[][] {
  const bodies = new Map<string, CellPolygon[]>();
  for (const cellPolygon of polygonsByLayer(cells, model.physicsLayerCount)) {
    const { cell, polygon } = cellPolygon;
    const key = bodyKey(polygon, localPosition(model, cell.coords).y);
    const body = bodies.get(key);
    if (body) body.push(cellPolygon);
    else bodies.set(key, [cellPolygon]);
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
    .flatMap((cell) => {
      const { collisionPolygons } = cell.tileData;
      spendGeometryWork(collisionPolygons.length * POLYGON_STEPS);
      return collisionPolygons.map((polygon) => ({ cell, polygon }));
    })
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

/** `piece` under the cell's transform, at the cell's `position`, relative to `origin`. */
function placedPiece(
  piece: ConvexPiece,
  alternativeId: number,
  position: Vector2,
  origin: Vector2
): ConvexPiece {
  spendGeometryWork(piece.length);
  return piece.map((corner) =>
    vector2Sub(vector2Add(transformedTilePoint(corner, alternativeId), position), origin)
  );
}

const localPosition = (grid: TileGrid, coords: Vector2): Vector2 => storedVector2(mapToLocalPx(grid, coords));
