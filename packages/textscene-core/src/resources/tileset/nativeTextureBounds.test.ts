import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { createResourcePipeline } from '../createResourcePipeline';
import { loaderSnapshots } from '../reading/loaderSnapshots';
import { sceneTables } from '../reading/reading.testkit';
import { nodeReference } from '../reading/scopedReference';
import { staticSnapshot } from '../reading/staticSnapshot.testkit';
import { TILE_SET } from './kind';

function tilesRef(type: string, data: string, region = 'Vector2i(8, 8)', declarations = '') {
  const scene = `${declarations}
[sub_resource type="PlaceholderTexture2D" id="sheet"]
size = Vector2(64, 64)

[sub_resource type="${type}" id="test"]
${data}

[sub_resource type="TileSetAtlasSource" id="atlas"]
texture = SubResource("test")
texture_region_size = ${region}
0:0/size_in_atlas = Vector2i(2, 1)
texture = SubResource("sheet")
1:0/size_in_atlas = Vector2i(1, 1)

[sub_resource type="TileSet" id="tiles"]
sources/0 = SubResource("atlas")`;
  return nodeReference('SubResource("tiles")', sceneTables(scene));
}

function placements(type: string, data: string, region?: string, declarations?: string) {
  const result = staticSnapshot({}).read(tilesRef(type, data, region, declarations), TILE_SET);
  expect(result.status).toBe('loaded');
  const tiles = result.value!.sources.get(0)!.tiles;
  return [...tiles].map(([coord, tile]) => [coord, tile.sizeInAtlas.x]);
}

const LATE_TILE = [['1:0', 1]];
const EARLY_TILE = [['0:0', 2]];

describe('atlas room read through native Texture2D getters', () => {
  it.each(['GradientTexture1D', 'CurveTexture', 'CurveXYZTexture'])(
    'reads the %s strip dimensions',
    (type) => {
      const width = 'width = 64\nwidth = 0';
      expect(placements(type, width)).toEqual(LATE_TILE);
      expect(placements(type, width, 'Vector2i(32, 1)')).toEqual(EARLY_TILE);
      expect(placements(type, 'width = 32', 'Vector2i(32, 1)')).toEqual([
        ['0:0', 1],
        ['1:0', 1],
      ]);
    }
  );

  it.each(['NoiseTexture2D', 'GradientTexture2D'])('retains the accepted %s dimensions', (type) => {
    expect(placements(type, 'width = 4\nwidth = 0\nheight = 64')).toEqual(LATE_TILE);
    expect(placements(type, 'height = 4\nheight = 0\nwidth = 64')).toEqual(LATE_TILE);
    expect(placements(type, 'width = 64\nheight = 64\nwidth = -1\nheight = -1')).toEqual(EARLY_TILE);
  });

  it.each([
    ['MeshTexture', 'image_size'],
    ['ExternalTexture', 'size'],
  ])('reads the %s pixel dimensions at each placement', (type, size) => {
    expect(placements(type, `${size} = Vector2(4, 4)`)).toEqual(LATE_TILE);
    expect(placements(type, `${size} = Vector2(64, 64)`)).toEqual(EARLY_TILE);
  });

  it('retains the last positive external texture size', () => {
    expect(placements('ExternalTexture', 'size = Vector2(64, 64)\nsize = Vector2(-1, -1)')).toEqual(
      EARLY_TILE
    );
  });

  it.each([
    ['', LATE_TILE],
    ['current_frame = 1\nframes = 2', LATE_TILE],
    ['frames = 2\ncurrent_frame = 1', EARLY_TILE],
    ['frames = 2\ncurrent_frame = 1\nframes = 1\ncurrent_frame = 1', EARLY_TILE],
  ] as const)('checks the accepted frame index before reading its texture (%s)', (writes, expected) => {
    expect(placements('AnimatedTexture', `${writes}\nframe_1/texture = SubResource("sheet")`)).toEqual(
      expected
    );
  });

  it.each([
    'CameraTexture',
    'CompressedTexture2D',
    'DPITexture',
    'PortableCompressedTexture2D',
    'Texture2DRD',
  ])('reads the initial %s dimensions', (type) => expect(placements(type, '')).toEqual(LATE_TILE));

  it.each([
    ['width="4" height="4"', '', '', LATE_TILE],
    ['width="64" height="64"', '', '', EARLY_TILE],
    ['width="4" height="4"', '', 'base_scale = 16\nbase_scale = -1', EARLY_TILE],
    ['viewBox="0 0 64 64"', '', '', EARLY_TILE],
    ['width="1in" height="1in"', '', '', EARLY_TILE],
    ['width="25%" height="25%" viewBox="0 0 64 64"', '', '', EARLY_TILE],
    ['', '<rect width="4" height="4"/>', '', LATE_TILE],
  ] as const)('measures an authored DPI texture (%s %s %s)', (attributes, children, scale, expected) => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" ${attributes}>${children}</svg>`;
    expect(placements('DPITexture', `_source = ${JSON.stringify(svg)}\n${scale}`)).toEqual(expected);
  });

  it('retains the loaded compressed size after a refused file path', async () => {
    const bytes = readFileSync(join(import.meta.dirname, '../formats/image/testing/four.ctex'));
    const { loader } = createResourcePipeline({
      loadResource: async (path, _hint, maxBytes) =>
        path === 'res://four.ctex' ? Uint8Array.from(bytes.subarray(0, maxBytes)).buffer : null,
    });
    const source = loaderSnapshots(loader);
    const unsubscribe = source.subscribe(() => {});
    try {
      const writes = 'load_path = "./four.ctex"\nload_path = "absent.ctex"';
      for (const [region, expected] of [
        ['Vector2i(8, 8)', LATE_TILE],
        ['Vector2i(2, 2)', EARLY_TILE],
      ] as const) {
        const ref = tilesRef('CompressedTexture2D', writes, region);
        await vi.waitFor(() => {
          const result = source.current().read(ref, TILE_SET);
          source.request();
          const tiles = result.value?.sources.get(0)?.tiles;
          expect(tiles && [...tiles].map(([coord, tile]) => [coord, tile.sizeInAtlas.x])).toEqual(expected);
        });
      }
    } finally {
      unsubscribe();
    }
  });

  const header = (x: number, y = x) => [...Array<number>(12).fill(0), x, 0, 0, 0, y, 0, 0, 0];
  const bytes = header(64);
  const packed = `_data = PackedByteArray(${bytes.join(',')})`;
  const typed = (type: string, elements: readonly (string | number)[] = bytes) =>
    `_data = Array[${type}]([${elements.join(',')}])`;

  it.each([
    [typed('bool'), LATE_TILE],
    [typed('int'), EARLY_TILE],
    [typed('NoSuchGodotClass'), EARLY_TILE],
    [typed('Object'), LATE_TILE],
    [typed('bool', ['"bad"', ...bytes.slice(1)]), LATE_TILE],
    [`${packed}\n${typed('bool')}`, LATE_TILE],
    [`${typed('bool')}\n${packed}`, EARLY_TILE],
    [`${packed}\n${typed('bool', ['"bad"', ...bytes.slice(1)])}`, EARLY_TILE],
    [`${packed}\n${typed('int', bytes.slice(1))}`, EARLY_TILE],
    [
      `${packed}\n${typed('Shader', ['SubResource("sheet")', ...Array<string>(19).fill('null')])}`,
      EARLY_TILE,
    ],
    [
      `${packed}\n${typed('Texture2D', ['SubResource("sheet")', ...Array<string>(19).fill('null')])}`,
      LATE_TILE,
    ],
    [typed('SubResource("sheet")'), EARLY_TILE],
  ] as const)('checks room after assigning portable texture bytes from %s', (writes, expected) => {
    expect(placements('PortableCompressedTexture2D', writes)).toEqual(expected);
  });

  const script = '[sub_resource type="GDScript" id="script"]';
  const scriptBytes = (x: number, y = x) => typed('SubResource("script")', header(x, y));
  const positions = (writes: string) => placements('PortableCompressedTexture2D', writes, undefined, script);

  it('preserves possible tiles until a script-constrained portable header is known', () => {
    expect(positions(`${packed}\n${scriptBytes(1)}`)).toEqual([...EARLY_TILE, ...LATE_TILE]);
    expect(positions(`${packed}\n${scriptBytes(64)}`)).toEqual(EARLY_TILE);
    expect(positions(`${packed}\n${scriptBytes(1)}\n${packed}`)).toEqual(EARLY_TILE);
    expect(positions(`${packed}\n${scriptBytes(1)}\n${scriptBytes(64)}`)).toEqual(EARLY_TILE);
    expect(positions(`${packed}\n${typed('SubResource("script")', Array<string>(20).fill('null'))}`)).toEqual(
      LATE_TILE
    );
  });

  it.each([
    [header(4), scriptBytes(1), LATE_TILE],
    [header(63), scriptBytes(64), EARLY_TILE],
    [header(4, 64), scriptBytes(64, 4), LATE_TILE],
  ] as const)('checks the tile against each possible portable header', (first, second, expected) => {
    const writes = `_data = PackedByteArray(${first.join(',')})\n${second}`;
    expect(positions(writes)).toEqual(expected);
    const portable = `${script}\n[sub_resource type="PortableCompressedTexture2D" id="portable"]\n${writes}`;
    for (const [type, key] of [
      ['CanvasTexture', 'diffuse_texture'],
      ['AnimatedTexture', 'frame_0/texture'],
      ['AtlasTexture', 'atlas'],
    ] as const) {
      expect(placements(type, `${key} = SubResource("portable")`, undefined, portable)).toEqual(expected);
    }
  });

  it('reads a portable texture header and retains its dimensions after empty data', () => {
    // portable_compressed_texture.cpp:62-74 sets the size even for a compression mode it rejects.
    const data = (width: number) =>
      `_data = PackedByteArray(255, 255, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, ${width}, 0, 0, 0, ${width}, 0, 0, 0)\n_data = PackedByteArray()`;
    expect(placements('PortableCompressedTexture2D', data(4))).toEqual(LATE_TILE);
    expect(placements('PortableCompressedTexture2D', data(64))).toEqual(EARLY_TILE);
  });
});
