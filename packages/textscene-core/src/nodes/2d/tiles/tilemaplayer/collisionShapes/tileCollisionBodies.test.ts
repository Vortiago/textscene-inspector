import { describe, expect, it } from 'vitest';
import { tileSetInScene } from '../../../../../resources/tileset/testing/readTileSet';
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

  it('makes the bodies in the order of the physics layers, whichever tile comes first', () => {
    const square = 'PackedVector2Array(0, 0, 8, 0, 8, 8, 0, 8)';
    const model = tileSetOf({}, { '2:1/0/physics_layer_1/polygon_0/points': square });
    // The last cell makes its bodies first.
    const cells = [placedCell([0, 0, 0, 0, 0]), placedCell([1, 0, 2, 1, 0])];
    const [{ bodies }] = tileCollisionQuadrants(model, cells, 16) as [TileCollisionQuadrant];
    const xs = bodies.map((pieces) => Math.min(...pieces.flat().map(({ x }) => x)));
    expect(xs[0]).toBeLessThan(xs.at(-1)!);
  });

  it('gives no quadrant for a layer with no cell', () => {
    expect(tileCollisionQuadrants(tileSetOf({}), [], 16)).toEqual([]);
  });

  it('gives no body for a cell whose tile is not in the TileSet', () => {
    const [quadrant] = tileCollisionQuadrants(tileSetOf({}), [placedCell([0, 0, 9, 9, 0])], 16);
    expect(quadrant).toBeUndefined();
  });
});
