import { expect, it } from 'vitest';
import { sceneTables } from '../reading/reading.testkit';
import { nodeReference } from '../reading/scopedReference';
import { staticSnapshot } from '../reading/staticSnapshot.testkit';
import { TILE_SET } from './kind';

it.each([
  [4, 'null', '1:0'],
  [64, 'null', '0:0'],
  [64, 'SubResource("box")', '0:0'],
  [64, 'SubResource("empty")', '0:0'],
] as const)('keeps the %d-pixel ImageTexture after the refused image %s', (side, refused, tile) => {
  const pixels = btoa('\xff'.repeat(side * side));
  const tables = sceneTables(`[sub_resource type="BoxMesh" id="box"]
[sub_resource type="Image" id="empty"]
[sub_resource type="Image" id="pixels"]
data = {"data": PackedByteArray("${pixels}"), "format": "Lum8", "width": ${side}, "height": ${side}, "mipmaps": false}
[sub_resource type="ImageTexture" id="first"]
image = SubResource("pixels")
image = ${refused}
[sub_resource type="GradientTexture2D" id="sheet"]
width = 64
height = 64
[sub_resource type="TileSetAtlasSource" id="atlas"]
texture = SubResource("first")
texture_region_size = Vector2i(8, 8)
0:0/size_in_atlas = Vector2i(2, 1)
texture = SubResource("sheet")
1:0/size_in_atlas = Vector2i(1, 1)
[sub_resource type="TileSet" id="tiles"]
sources/0 = SubResource("atlas")`);
  const read = staticSnapshot({}).read(nodeReference('SubResource("tiles")', tables), TILE_SET);
  expect(read.value && [...read.value.sources.get(0)!.tiles.keys()]).toEqual([tile]);
});
