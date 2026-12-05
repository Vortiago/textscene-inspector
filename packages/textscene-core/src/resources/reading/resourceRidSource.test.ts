import { describe, expect, it } from 'vitest';
import { MULTI_MESH } from '../meshes/multimesh/kind';
import { sceneTables } from './reading.testkit';
import { nodeReference } from './scopedReference';
import { staticSnapshot } from './staticSnapshot.testkit';

const snapshot = staticSnapshot({});
const transform = [1, 0, 0, 37, 0, 1, 0, 5, 0, 0, 1, 3];
const svg = JSON.stringify('<svg width="8" height="8"><rect width="8" height="8"/></svg>');

function readRidKeys(resources: string, second: string, equal: boolean) {
  const buffer = equal ? [...transform, 1, 1, 1, 1] : transform;
  const tables = sceneTables(`[sub_resource type="BoxMesh" id="box"]
${resources}
[sub_resource type="MultiMesh" id="mesh"]
mesh = SubResource("box")
transform_format = 1
use_colors = Dictionary[Array,int]({Array[RID]([SubResource("a")]):"bad", ${second}:1})
instance_count = 1
buffer = PackedFloat32Array(${buffer.join(',')})`);
  const result = snapshot.read(nodeReference('SubResource("mesh")', tables), MULTI_MESH);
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

  it.each([
    ['AtlasTexture', '', true],
    ['MeshTexture', '', true],
    ['Resource', '', true],
    ['GradientTexture2D', '', false],
    ['CompressedTexture2D', '', false],
    ['AnimatedTexture', '', false],
    ['Shader', '', true],
    ['Shader', 'code = "shader_type canvas_item;"', false],
    ['DPITexture', '_source = "unreadable XML"', true],
    ['DPITexture', `_source = ""\n_source = ${svg}`, false],
    ['DPITexture', `_source = ${svg}\n_source = ""`, true],
  ] as const)('compares the %s RID from %s to the empty RID', (type, properties, equal) => {
    readRidKeys(`[sub_resource type="${type}" id="a"]\n${properties}`, '[RID()]', equal);
  });
});
