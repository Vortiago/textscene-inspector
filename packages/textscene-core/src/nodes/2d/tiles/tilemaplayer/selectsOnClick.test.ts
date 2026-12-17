import { describe, expect, it } from 'vitest';
import './index';
import { clickedItemOfText } from '../../../../r3f/editRect/selectsOnClick.testkit';
import { tileMapLayerSelectsOnClick } from './selectsOnClick';

// Cells (0, 0) and (2, 1) of source 0, and (-1, -1) of source 3, which the tile set lacks.
const TILE_MAP_DATA =
  'tile_map_data = PackedByteArray(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 255, 255, 255, 255, 3, 0, 0, 0, 0, 0, 0, 0, 2, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0)';
const TILE_SET_REF = 'tile_set = SubResource("TileSet_1")';

function tileSetText(properties: string): string {
  return `[sub_resource type="TileSet" id="TileSet_1"]\n${properties}\n`;
}

const SQUARE = tileSetText('tile_size = Vector2i(16, 16)');
const ISOMETRIC = tileSetText('tile_shape = 1\ntile_size = Vector2i(128, 64)');
const HEXAGON_VERTICAL = tileSetText('tile_shape = 3\ntile_offset_axis = 1\ntile_size = Vector2i(110, 94)');

describe('tileMapLayerSelectsOnClick', () => {
  it.each([
    ['a used cell', SQUARE, TILE_SET_REF, { x: 4, y: 4 }, true],
    ['an empty cell', SQUARE, TILE_SET_REF, { x: 40, y: 40 }, false],
    ['a used cell of a source the tile set lacks', SQUARE, TILE_SET_REF, { x: -4, y: -4 }, true],
    ['a negative coordinate floors, not truncates', SQUARE, TILE_SET_REF, { x: -4, y: 4 }, false],
    ['no tile_set', '', '', { x: 4, y: 4 }, false],
    ['an isometric cell centre', ISOMETRIC, TILE_SET_REF, { x: 384, y: 64 }, true],
    [
      'an isometric corner, which belongs to the cell above and to the left',
      ISOMETRIC,
      TILE_SET_REF,
      { x: 0, y: 0 },
      true,
    ],
    ['an isometric corner of an empty cell', ISOMETRIC, TILE_SET_REF, { x: 128, y: 0 }, false],
    ['a vertical hexagon cell centre', HEXAGON_VERTICAL, TILE_SET_REF, { x: 220, y: 141 }, true],
    ['a vertical hexagon empty cell centre', HEXAGON_VERTICAL, TILE_SET_REF, { x: 330, y: 141 }, false],
  ] as const)('%s', (_case, tileSet, tileSetProperty, point, selects) => {
    const item = clickedItemOfText('TileMapLayer', `${tileSetProperty}\n${TILE_MAP_DATA}`, {
      subResources: tileSet,
    });
    expect(tileMapLayerSelectsOnClick(item, point, 0)).toBe(selects);
  });

  it('misses on a layer with no tile data', () => {
    const item = clickedItemOfText('TileMapLayer', TILE_SET_REF, { subResources: SQUARE });
    expect(tileMapLayerSelectsOnClick(item, { x: 4, y: 4 }, 0)).toBe(false);
  });
});
