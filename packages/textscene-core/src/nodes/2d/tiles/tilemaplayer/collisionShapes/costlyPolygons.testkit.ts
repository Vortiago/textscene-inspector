import { tileSetInScene } from '../../../../../resources/tileset/testing/readTileSet';
import type { TileSetModel } from '../../../../../resources/tileset/types';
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

/** `count` bars each way: their union has a hole for each square between them. */
export const crossingBars = (count: number): string[] =>
  Array.from({ length: count }, (_, i) => i * 10).flatMap((at) => [
    `PackedVector2Array(${at}, 0, ${at + 4}, 0, ${at + 4}, ${count * 10}, ${at}, ${count * 10})`,
    `PackedVector2Array(0, ${at}, ${count * 10}, ${at}, ${count * 10}, ${at + 4}, 0, ${at + 4})`,
  ]);

/** One polygon with `teeth` teeth: the cut tests each ear against each corner. */
export const comb = (teeth: number): string => {
  const edge = Array.from({ length: teeth }, (_, i) => `${i * 2}, 100, ${i * 2 + 1}, 1`);
  return `PackedVector2Array(${edge.join(', ')}, ${teeth * 2}, 100, ${teeth * 2}, 0, 0, 0)`;
};
