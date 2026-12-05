import { describe, expect, it } from 'vitest';
import { dpiSizeAtLoad } from '../textures/texture2d/dpiSizeAtLoad';
import { MULTI_MESH } from '../meshes/multimesh/kind';
import { sceneTables } from './reading.testkit';
import { nodeReference } from './scopedReference';
import { staticSnapshot } from './staticSnapshot.testkit';

const snapshot = staticSnapshot({});
const transform = [1, 0, 0, 37, 0, 1, 0, 5, 0, 0, 1, 3];
const svg = JSON.stringify('<svg width="8" height="8"><rect width="8" height="8"/></svg>');

function readRidKeys(
  resources: string,
  second: string,
  equal: boolean,
  first = 'SubResource("a")',
  source = snapshot
) {
  const buffer = equal ? [...transform, 1, 1, 1, 1] : transform;
  const tables = sceneTables(`[sub_resource type="BoxMesh" id="box"]
${resources}
[sub_resource type="MultiMesh" id="mesh"]
mesh = SubResource("box")
transform_format = 1
use_colors = Dictionary[Array,int]({Array[RID]([${first}]):"bad", ${second}:1})
instance_count = 1
buffer = PackedFloat32Array(${buffer.join(',')})`);
  const result = source.read(nodeReference('SubResource("mesh")', tables), MULTI_MESH);
  expect(result.value?.drawn.usesColors).toBe(equal);
  expect(result.value?.drawn.buffer).toEqual(new Float32Array(buffer));
}

describe('resource RIDs in assigned dictionary keys', () => {
  it('follows the current sheet through nested atlases when the scene is reparsed', () => {
    for (const sheet of ['first', 'second', 'first']) {
      const resources = `[sub_resource type="GradientTexture2D" id="first"]
[sub_resource type="GradientTexture2D" id="second"]
[sub_resource type="AtlasTexture" id="inner"]
atlas = SubResource("${sheet}")
[sub_resource type="AtlasTexture" id="a"]
atlas = SubResource("inner")`;
      readRidKeys(resources, 'Array[RID]([SubResource("first")])', sheet === 'first');
    }
  });

  it('keeps DPI size unknown when the saved source cannot be read as a Variant', () => {
    expect(dpiSizeAtLoad({ _source: 'invalid_token' })).toBeNull();
  });

  it.each([
    ['// no code', true],
    ['// no code\n', false],
    ['#define FOO\n', true],
    ['#define FOO\r\n', true],
    ['#undef FOO\r', true],
    ['#define\u200bFOO', true],
    ['#undef FOO\u00a0', false],
    ['#pragma disable_preprocessor\r\n', true],
    ['#error no', false],
  ] as const)('reads the RID of a .gdshader containing %j', (code, equal) => {
    readRidKeys(
      '[ext_resource type="Shader" path="res://s.gdshader" id="s"]',
      '[RID()]',
      equal,
      'ExtResource("s")',
      staticSnapshot({ 'res://s.gdshader': code })
    );
  });

  it.each([
    ['AtlasTexture', '', true],
    ['AtlasTexture', 'atlas = SubResource("box")', true],
    ['MeshTexture', '', true],
    ['Resource', '', true],
    ['GradientTexture2D', '', false],
    ['CompressedTexture2D', '', false],
    ['AnimatedTexture', '', false],
    ['Shader', '', true],
    ['Shader', 'code = "shader_type canvas_item;"', false],
    ['Shader', 'code = &"shader_type canvas_item;"', false],
    ['Shader', 'code = "shader_type canvas_item;"\ncode = null', false],
    ['Shader', 'code = &"// no code"', true],
    ['Shader', 'code = "/* a */"', true],
    ['Shader', `code = ${JSON.stringify('// no code\n')}`, false],
    ['Shader', `code = ${JSON.stringify('/* a\nb */')}`, false],
    ['Shader', 'code = " // no code"', false],
    ['Shader', 'code = "#define FOO"', true],
    ['Shader', 'code = "#error no"', false],
    ['Shader', `code = ${JSON.stringify('#ifdef ABSENT\nshader_type spatial;\n#endif')}`, false],
    ['Shader', `code = ${JSON.stringify('#define NOTHING\nNOTHING')}`, false],
    ['Shader', 'code = "shader_type spatial;"\ncode = "#define FOO"', true],
    ['Shader', 'code = "// no code"\ncode = "shader_type canvas_item;"', false],
    ['DPITexture', '_source = "unreadable XML"', true],
    ['DPITexture', '_source = "<svg"', true],
    ['DPITexture', '_source = "<svg/>"', true],
    ['DPITexture', '_source = "<svg>text</svg>"', false],
    ['DPITexture', '_source = "<svg=bogus></svg>"', true],
    ['DPITexture', `_source = ${JSON.stringify('<unknown/><svg viewBox="0 0 8 8"/>')}`, false],
    [
      'DPITexture',
      `_source = ${JSON.stringify('<!DOCTYPE svg [<!ENTITY label "Example">]><svg width="8" height="8"/>')}`,
      false,
    ],
    ['DPITexture', `_source = ${JSON.stringify('<svg width="4294967296" height="1"/>')}`, true],
    ['DPITexture', `_source = &${svg}`, false],
    ['DPITexture', `_source = ""\n_source = ${svg}`, false],
    ['DPITexture', `_source = ${svg}\n_source = ""`, true],
    ['DPITexture', `_source = ${svg}\n_source = "not SVG"`, true],
    ['DPITexture', `_source = ${svg}\nbase_scale = nan`, true],
    ['DPITexture', `_source = ${svg}\nbase_scale = inf`, true],
    ['DPITexture', `_source = ${svg}\nbase_scale = 0.000001\nbase_scale = -1`, true],
    ['DPITexture', `_source = ${svg}\nbase_scale = 0.000001\nbase_scale = 1`, false],
  ] as const)('compares the inline and subresource %s RID from %s to RID()', (type, properties, equal) => {
    const args = properties
      .split('\n')
      .map((line) => line.replace(/^(\w+) = /, '"$1":'))
      .join(', ');
    readRidKeys('', '[RID()]', equal, `Object(${type},${args})`);
    readRidKeys(`[sub_resource type="${type}" id="a"]\n${properties}`, '[RID()]', equal);
  });
});
