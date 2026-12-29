import { describe, expect, it, vi } from 'vitest';
import { tileSetInScene } from '../../../../../resources/tileset/testing/readTileSet';
import {
  crossingBars,
  filledComb,
  octagonalHole,
  SOLID_TILE,
  solidCell,
  tileOfCostlyPolygons,
  tileSetOfPolygons,
} from './costlyPolygons.testkit';
import { tileCollisionQuadrants, type TileCollisionQuadrant } from './tileCollisionBodies';
import measured from './tileCollisionBodies.godot.json';

type Cell = [x: number, y: number, atlasX: number, atlasY: number, alternativeId: number];

const tileSetOf = (tileSet: Record<string, string>, atlas: Record<string, string> = {}) =>
  tileSetInScene(
    'SubResource("ts")',
    [
      {
        id: 'atlas',
        type: 'TileSetAtlasSource',
        data: {
          texture: 'ExtResource("2")',
          texture_region_size: 'Vector2i(32, 32)',
          ...Object.fromEntries(
            ['0:0', '1:0', '2:0', '3:0', '0:1', '1:1', '2:1', '3:1'].map((at) => [`${at}/0`, '0'])
          ),
          ...measured.atlas,
          ...atlas,
        },
      },
      {
        id: 'ts',
        type: 'TileSet',
        data: {
          'physics_layer_1/collision_layer': '1',
          'sources/0': 'SubResource("atlas")',
          ...tileSet,
        },
      },
    ],
    [{ id: '2', type: 'Texture2D', path: 'res://tiles.png' }]
  )!;

const placedCell = ([x, y, atlasX, atlasY, alternativeId]: Cell) => ({
  coords: { x, y },
  sourceId: 0,
  atlasCoords: { x: atlasX, y: atlasY },
  alternativeId,
});

/** `side` by `side` cells from column `left` on, with a gap for one in eight. */
const noisySquare = (left: number, side: number) =>
  Array.from({ length: side * side }, (_, i) => ({ x: i % side, y: Math.floor(i / side) }))
    .filter(({ x, y }) => (7 * x + 11 * y + x * y) % 4 !== 0)
    .map(({ x, y }) => solidCell(left + x, y));

describe('tileCollisionQuadrants', () => {
  it.each(measured.cases)('gives the shapes Godot holds for $name', (measuredCase) => {
    const { tileSet, cells, quadrantSize, quadrants } = measuredCase;
    const ours = tileCollisionQuadrants(
      tileSetOf(tileSet as Record<string, string>),
      (cells as Cell[]).map(placedCell),
      quadrantSize
    );
    const shapes = ours
      .map(({ origin, bodies }) => ({
        origin: [origin.x, origin.y],
        bodies: bodies.map((pieces) => pieces.map((piece) => piece.map(({ x, y }) => [x, y]))),
      }))
      .sort((a, b) => a.origin[0]! - b.origin[0]! || a.origin[1]! - b.origin[1]!);
    expect(shapes).toEqual(quadrants);
  });

  it('names the square of cells that a quadrant covers', () => {
    const cells = [placedCell([-1, 0, 0, 0, 0]), placedCell([17, 5, 0, 0, 0])];
    const quadrants = tileCollisionQuadrants(tileSetOf({}), cells, 16);
    expect(quadrants.map(({ coords }) => coords)).toEqual([
      { x: -1, y: 0 },
      { x: 1, y: 0 },
    ]);
  });

  it('keeps tiles apart that move along y at different speeds', () => {
    const model = tileSetOf({}, { '0:1/0/physics_layer_0/linear_velocity': 'Vector2(0, 20)' });
    const cells = [placedCell([0, 0, 0, 0, 0]), placedCell([1, 0, 0, 1, 0])];
    expect(tileCollisionQuadrants(model, cells, 16)[0]!.bodies).toHaveLength(2);
  });

  it('leaves out a body with no piece', () => {
    const model = tileSetOf({}, { '0:0/0/physics_layer_1/polygons_count': '1' });
    expect(tileCollisionQuadrants(model, [placedCell([0, 0, 0, 0, 0])], 16)[0]!.bodies).toHaveLength(1);
  });

  it('makes the bodies in the order of the physics layers, whichever tile comes first or last', () => {
    const model = tileSetOf(
      {},
      {
        '0:1/0/physics_layer_0/polygons_count': '0',
        '0:1/0/physics_layer_1/polygon_0/points': 'PackedVector2Array(0, 0, 8, 0, 8, 8, 0, 8)',
      }
    );
    const cells = [placedCell([0, 0, 0, 1, 0]), placedCell([1, 0, 0, 0, 0]), placedCell([2, 0, 0, 1, 0])];
    const [{ bodies }] = tileCollisionQuadrants(model, cells, 16) as [TileCollisionQuadrant];
    expect(bodies.map((pieces) => pieces.length)).toEqual([1, 2]);
  });

  it('reads the polygons of a cell as often for many physics layers as for one', () => {
    const readsWith = (layerCount: number): number => {
      const layers = Array.from({ length: layerCount }, (_, layer) => layer);
      const square = 'PackedVector2Array(0, 0, 8, 0, 8, 8, 0, 8)';
      const model = tileSetOf(
        Object.fromEntries(layers.map((layer) => [`physics_layer_${layer}/collision_layer`, '1'])),
        Object.fromEntries(layers.map((layer) => [`0:0/0/physics_layer_${layer}/polygon_0/points`, square]))
      );
      const tileData = model.sources.get(0)!.tiles.get('0:0')!.alternatives.get(0)!;
      const { collisionPolygons } = tileData;
      const read = vi.fn(() => collisionPolygons);
      Object.defineProperty(tileData, 'collisionPolygons', { get: read });
      const [quadrant] = tileCollisionQuadrants(model, [placedCell([0, 0, 0, 0, 0])], 16);
      expect(quadrant!.bodies).toHaveLength(layerCount);
      return read.mock.calls.length;
    };
    expect(readsWith(40)).toBe(readsWith(1));
  });

  it('gives no quadrant for a layer with no cell', () => {
    expect(tileCollisionQuadrants(tileSetOf({}), [], 16)).toEqual([]);
  });

  it('gives no body for a cell whose tile is not in the TileSet', () => {
    const [quadrant] = tileCollisionQuadrants(tileSetOf({}), [placedCell([0, 0, 9, 9, 0])], 16);
    expect(quadrant).toBeUndefined();
  });

  it.each([
    ['whose merge', crossingBars(40)],
    ['with a polygon whose cut', filledComb(3500)],
  ])('refuses a body %s takes too much work, and keeps the other bodies', (_name, polygons) => {
    const square = 'PackedVector2Array(0, 0, 8, 0, 8, 8, 0, 8)';
    const model = tileSetOf(
      {},
      {
        ...Object.fromEntries(
          polygons.map((points, i) => [`0:0/0/physics_layer_0/polygon_${i}/points`, points])
        ),
        '0:0/0/physics_layer_1/polygon_0/points': square,
      }
    );
    const [quadrant] = tileCollisionQuadrants(model, [placedCell([0, 0, 0, 0, 0])], 16);
    expect(quadrant).toMatchObject({ hasRefusedBody: true, bodies: [[expect.any(Array)]] });
  });

  it('refuses no body of a large layer', () => {
    const side = 256;
    const quadrants = tileCollisionQuadrants(tileSetOfPolygons([SOLID_TILE]), noisySquare(0, side), 16);
    expect(quadrants).toHaveLength((side / 16) ** 2);
    expect(quadrants.every(({ bodies }) => bodies.length === 1)).toBe(true);
  });

  it('refuses no body of a square of tiles that each have a hole', () => {
    const cells = Array.from({ length: 256 }, (_, i) => solidCell(i % 16, Math.floor(i / 16)));
    const [quadrant] = tileCollisionQuadrants(tileSetOfPolygons(octagonalHole()), cells, 16);
    expect(quadrant).toMatchObject({ hasRefusedBody: false, bodies: [expect.any(Array)] });
  });

  it.each([
    ['draws an ordinary square after 8 costly ones, on the steps its own cells add', 8, 1],
    ['draws nothing past the limit of the layer', 9, 0],
  ])('%s', (_name, costlyCount, bodyCount) => {
    const model = tileSetOfPolygons([SOLID_TILE]);
    model.sources.get(0)!.tiles.set('1:0', tileOfCostlyPolygons());
    const costly = Array.from({ length: costlyCount }, (_, i) => ({
      ...solidCell(i * 32, 0),
      atlasCoords: { x: 1, y: 0 },
    }));
    const cells = [...costly, ...noisySquare(costlyCount * 32, 32)];
    expect(tileCollisionQuadrants(model, cells, 32).at(-1)!.bodies).toHaveLength(bodyCount);
  });
});
