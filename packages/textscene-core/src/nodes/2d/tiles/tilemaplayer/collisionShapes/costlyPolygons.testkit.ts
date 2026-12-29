import { tileSetInScene } from '../../../../../resources/tileset/testing/readTileSet';
import type { AtlasTileModel, TileSetModel } from '../../../../../resources/tileset/types';
import type { PlacedCell } from '../../shared/tileData';

/** A TileSet with one tile of 32 px, which has the polygons on its one physics layer. */
export function tileSetOfPolygons(polygons: readonly string[]): TileSetModel {
  const points = polygons.map((corners, i) => [`0:0/0/physics_layer_0/polygon_${i}/points`, corners]);
  return tileSetInScene(
    'SubResource("ts")',
    [
      {
        id: 'atlas',
        type: 'TileSetAtlasSource',
        data: {
          texture: 'ExtResource("2")',
          texture_region_size: 'Vector2i(32, 32)',
          '0:0/0': '0',
          ...Object.fromEntries(points),
        },
      },
      {
        id: 'ts',
        type: 'TileSet',
        data: {
          tile_size: 'Vector2i(32, 32)',
          'physics_layer_0/collision_layer': '1',
          'sources/0': 'SubResource("atlas")',
        },
      },
    ],
    [{ id: '2', type: 'Texture2D', path: 'res://tiles.png' }]
  )!;
}

export const solidCell = (x: number, y: number): PlacedCell => ({
  coords: { x, y },
  sourceId: 0,
  atlasCoords: { x: 0, y: 0 },
  alternativeId: 0,
});

/** The polygon of a tile of 32 px that is solid all over. */
export const SOLID_TILE = 'PackedVector2Array(-16, -16, 16, -16, 16, 16, -16, 16)';

/** A tile with more polygons than one body may sort. The list is empty, so the test makes no polygon. */
export function tileOfCostlyPolygons(): AtlasTileModel {
  const tile = tileSetOfPolygons([]).sources.get(0)!.tiles.get('0:0')!;
  tile.alternatives.get(0)!.collisionPolygons = new Array(2 ** 23);
  return tile;
}

/** `count` bars each way: their union has a hole for each square between them. */
export const crossingBars = (count: number): string[] =>
  Array.from({ length: count }, (_, i) => i * 10).flatMap((at) => [
    `PackedVector2Array(${at}, 0, ${at + 4}, 0, ${at + 4}, ${count * 10}, ${at}, ${count * 10})`,
    `PackedVector2Array(0, ${at}, ${count * 10}, ${at}, ${count * 10}, ${at + 4}, 0, ${at + 4})`,
  ]);

/** A comb, which is costly to cut, and a box over it, so that their union is cheap to cut. */
export const filledComb = (teeth: number): string[] => {
  const width = teeth * 2;
  const edge = Array.from({ length: teeth }, (_, i) => `${i * 2}, 100, ${i * 2 + 1}, 1`);
  return [
    `PackedVector2Array(${edge.join(', ')}, ${width}, 100, ${width}, 0, 0, 0)`,
    `PackedVector2Array(0, 0, ${width}, 0, ${width}, 100, 0, 100)`,
  ];
};

/** The polygons of a solid tile of 32 px around an eight-sided hole. */
export const octagonalHole = (): string[] => {
  const border = [
    [16, 0],
    [16, 16],
    [0, 16],
    [-16, 16],
    [-16, 0],
    [-16, -16],
    [0, -16],
    [16, -16],
  ];
  const hole = border.map((_corner, i) => [9 * Math.cos((i * Math.PI) / 4), 9 * Math.sin((i * Math.PI) / 4)]);
  return border.map((corner, i) => {
    const next = (i + 1) % border.length;
    return `PackedVector2Array(${[hole[i], corner, border[next], hole[next]].join(', ')})`;
  });
};
