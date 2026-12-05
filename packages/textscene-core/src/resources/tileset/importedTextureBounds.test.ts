import { describe, expect, it, vi } from 'vitest';
import { createResourcePipeline } from '../createResourcePipeline';
import { LOAD_OUTCOMES, TEXTURE_FILES } from '../fileKinds';
import { ddsFile } from '../formats/image/dds.testkit';
import { snapshotOver } from '../reading';
import { loaderSnapshots } from '../reading/loaderSnapshots';
import { sceneTables } from '../reading/reading.testkit';
import { nodeReference } from '../reading/scopedReference';
import { TILE_SET } from './kind';

function tileSetWithImportedTexture(path: string, asImage = false) {
  const tables = sceneTables(`[ext_resource type="Texture2D" path="${path}" id="first"]
${asImage ? '[sub_resource type="ImageTexture" id="image_texture"]\nimage = ExtResource("first")' : ''}
[sub_resource type="GradientTexture2D" id="sheet"]
width = 64
height = 64
[sub_resource type="TileSetAtlasSource" id="atlas"]
texture = ${asImage ? 'SubResource("image_texture")' : 'ExtResource("first")'}
texture_region_size = Vector2i(8, 8)
0:0/size_in_atlas = Vector2i(2, 1)
texture = SubResource("sheet")
1:0/size_in_atlas = Vector2i(1, 1)
[sub_resource type="TileSet" id="ts"]
sources/0 = SubResource("atlas")`);
  return nodeReference('SubResource("ts")', tables);
}

describe('atlas bounds while replacing an external texture', () => {
  it.each([
    [ddsFile(), '1:0'],
    [ddsFile(0, 0, undefined, 64), '0:0'],
    [ddsFile(0x200), '1:0'],
  ] as const)('uses the native DDS dimensions and class', async (file, tile) => {
    const path = 'res://first.dds';
    const { loader } = createResourcePipeline({
      loadResource: async (requested, _hint, maxBytes) =>
        requested === path ? file.slice(0, maxBytes) : null,
    });
    const snapshots = loaderSnapshots(loader);
    const unsubscribe = snapshots.subscribe(() => {});
    try {
      const ref = tileSetWithImportedTexture(path);
      await vi.waitFor(() => {
        const result = snapshots.current().read(ref, TILE_SET);
        snapshots.request();
        expect(result.value && [...result.value.sources.get(0)!.tiles.keys()]).toEqual([tile]);
      });
    } finally {
      unsubscribe();
    }
  });

  it.each([
    ['Image', false, '1:0'],
    ['Texture2DArray', false, '1:0'],
    ['CompressedTexture2D', false, '0:0'],
    ['Image', true, '0:0'],
    ['CompressedTexture2D', true, '1:0'],
  ] as const)(
    'checks the %s import class when browser pixels exist (ImageTexture.image: %s)',
    (resourceType, asImage, tile) => {
      const path = 'res://first.png';
      const snapshot = snapshotOver({
        getCached: () => null,
        loaded: (kind, address) => {
          if (address !== path) return null;
          if (kind === LOAD_OUTCOMES) return { isFailed: false, resourceType };
          if (kind === TEXTURE_FILES) return { image: { width: 64, height: 64 } };
          return null;
        },
      });
      const result = snapshot.read(tileSetWithImportedTexture(path, asImage), TILE_SET);
      expect(result.value && [...result.value.sources.get(0)!.tiles.keys()]).toEqual([tile]);
    }
  );
});
