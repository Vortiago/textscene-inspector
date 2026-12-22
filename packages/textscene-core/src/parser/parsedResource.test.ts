/**
 * parseTresFile: the `[gd_resource]` header type, the `[ext_resource]`/`[sub_resource]`
 * sections and the `[resource]` body, all as raw value strings.
 */
import { describe, it, expect } from 'vitest';
import { propertyWrites } from './overridePropertyWrites';
import { parseShaderFile, parseTresFile } from './parsedResource';

const TILESET_TRES = `[gd_resource type="TileSet" load_steps=3 format=3 uid="uid://x"]

[ext_resource type="Texture2D" uid="uid://y" path="res://tileset/isotiles.png" id="1"]

[sub_resource type="TileSetAtlasSource" id="TileSetAtlasSource_s3w07"]
texture = ExtResource("1")
margins = Vector2i(28, 75)
texture_region_size = Vector2i(135, 105)
0:0/0 = 0
0:0/1 = 1
0:0/1/flip_h = true

[resource]
tile_shape = 1
tile_layout = 5
tile_size = Vector2i(128, 64)
sources/0 = SubResource("TileSetAtlasSource_s3w07")
`;

describe('parseTresFile', () => {
  it('captures the resource type, ext/sub resources, and [resource] properties as raw strings', () => {
    const parsed = parseTresFile(TILESET_TRES);

    expect(parsed.resourceType).toBe('TileSet');
    expect(parsed.extResources).toEqual([{ id: '1', type: 'Texture2D', path: 'res://tileset/isotiles.png' }]);
    expect(parsed.subResources).toHaveLength(1);
    expect(parsed.subResources[0]!.type).toBe('TileSetAtlasSource');
    expect(parsed.subResources[0]!.data['0:0/1/flip_h']).toBe('true');
    expect(parsed.properties).toMatchObject({
      tile_shape: '1',
      tile_layout: '5',
      tile_size: 'Vector2i(128, 64)',
      'sources/0': 'SubResource("TileSetAtlasSource_s3w07")',
    });
  });

  it('throws on a file without a [gd_resource] header', () => {
    expect(() => parseTresFile('[gd_scene format=3]\n')).toThrow(/gd_resource/);
  });

  it('preserves repeated property writes in authored order in [sub_resource] and [resource]', () => {
    const parsed = parseTresFile(`[gd_resource type="TileSet" format=3]

[sub_resource type="TileSetAtlasSource" id="a"]
texture_region_size = Vector2i(4, 4)
texture_region_size = Vector2i(16, 16)
texture_region_size = Vector2i(4, 4)

[resource]
sources/01 = SubResource("small")
sources/1 = SubResource("large")
sources/01 = SubResource("small")
`);

    expect(propertyWrites(parsed.subResources[0]!.data)).toEqual([
      ['texture_region_size', 'Vector2i(4, 4)'],
      ['texture_region_size', 'Vector2i(16, 16)'],
      ['texture_region_size', 'Vector2i(4, 4)'],
    ]);
    expect(propertyWrites(parsed.properties)).toEqual([
      ['sources/01', 'SubResource("small")'],
      ['sources/1', 'SubResource("large")'],
      ['sources/01', 'SubResource("small")'],
    ]);
  });

  it('keeps the type of the first header where Godot refuses a later one', () => {
    const text = '[gd_resource type="Gradient" format=3]\n[resource]\n[gd_resource x=\n[resource]\n';
    expect(parseTresFile(text).resourceType).toBe('Gradient');
  });

  // Godot 4.6.3 prints the same error for each of these headers.
  it.each([
    ['[gd_resource x=[1 2] type="Resource"\n[resource]\n', "Expected ',' at line 1"],
    ['[gd_resource format=3 x=[1]\n[resource]\n', 'Expected identifier at line 2'],
    ['[gd_resource type="Resource\n[resource]\n', "Expected value, got 'ERROR' at line 3"],
  ])('names why Godot refuses a header it reads no type from: %j', (text, cause) => {
    expect(() => parseTresFile(text)).toThrow(`Invalid .tres file: ${cause}`);
  });

  it.each(['', '[gd_resource format=3]\n[resource]\n', '[gd_scene format=3]\n[node name="A" x=]\n'])(
    'names the missing type of a file with no refused header: %j',
    (text) => {
      expect(() => parseTresFile(text)).toThrow('Invalid .tres file: missing [gd_resource] header type');
    }
  );
});

describe('parseShaderFile', () => {
  it('reads a .gdshader as a Shader whose code is the file text', () => {
    expect(parseShaderFile('shader_type fog;\n')).toEqual({
      resourceType: 'Shader',
      properties: { code: '"shader_type fog;\n"' },
      extResources: [],
      subResources: [],
    });
  });

  it('writes the code as Godot writes a string, with its quotes and backslashes escaped (edge case)', () => {
    expect(parseShaderFile('// "a" \\ b').properties['code']).toBe('"// \\"a\\" \\\\ b"');
  });

  it('reads an empty file as a Shader with empty code (edge case)', () => {
    expect(parseShaderFile('').properties['code']).toBe('""');
  });
});
