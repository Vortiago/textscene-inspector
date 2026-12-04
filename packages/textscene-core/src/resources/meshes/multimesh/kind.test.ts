import { describe, expect, it } from 'vitest';
import { centredAabb, EMPTY_AABB } from '../../../godot/math/aabb';
import { sceneTables } from '../../reading/reading.testkit';
import { staticSnapshot } from '../../reading/staticSnapshot.testkit';
import { nodeReference } from '../../reading/scopedReference';
import { subResource } from '../../../testing/subResource';
import { multiMeshAabb } from './aabb';
import { MULTI_MESH } from './kind';

function readOnly(data: Record<string, string>, type = 'MultiMesh') {
  const scene = { internalResources: [subResource(type, 'only', data)], externalResources: [] };
  return staticSnapshot({}).read(nodeReference('SubResource("only")', scene), MULTI_MESH);
}

describe('MULTI_MESH', () => {
  it('keeps the mesh slot with the tables of the MultiMesh', () => {
    const read = readOnly({ instance_count: '1', mesh: 'SubResource("box")' });
    expect(read.value?.meshReference.ref).toBe('SubResource("box")');
  });

  it('declines a MultiMesh with an unreadable packed array', () => {
    const read = readOnly({ instance_count: '1', buffer: 'PackedFloat32Array(1, x)' });
    expect(read).toMatchObject({ status: 'unavailable', reason: 'undecodable' });
  });

  it('answers wrong-type for another class', () => {
    expect(readOnly({}, 'BoxMesh')).toMatchObject({ status: 'unavailable', reason: 'wrong-type' });
  });
});

describe('MultiMesh setter replay', () => {
  const transform = new Float32Array([1, 0, 0, 8, 0, 1, 0, 3, 0, 0, 1, -5]);
  const finite = `buffer = PackedFloat32Array(${transform.join(', ')})`;
  const nonFinite = 'buffer = PackedFloat32Array(1, 0, 0, nan, 0, 1, 0, 3, 0, 0, 1, -5)';
  const customAabb = 'custom_aabb = AABB(-1, -1, -1, 2, 2, 2)';
  const clearAabb = 'custom_aabb = AABB(0, 0, 0, 0, 0, 0)';
  const box = centredAabb({ x: 1, y: 1, z: 1 });
  const translatedBox = { position: { x: 7.5, y: 2.5, z: -5.5 }, size: box.size };

  function readWrites(...writes: string[]) {
    const scene = sceneTables(`[sub_resource type="BoxMesh" id="box"]
[sub_resource type="MultiMesh" id="mm"]
transform_format = 1
instance_count = 1
mesh = SubResource("box")
${writes.join('\n')}`);
    return staticSnapshot({}).read(nodeReference('SubResource("mm")', scene), MULTI_MESH);
  }

  it('keeps the buffer and its bounds when the instance count is set to the current count', () => {
    const read = readWrites(finite, 'instance_count = 1');
    expect(read.value?.drawn.buffer).toEqual(transform);
    expect(read.value && multiMeshAabb(read.value, box)).toEqual(translatedBox);
  });

  it('uses a finite buffer that overwrites a non-finite buffer', () => {
    const read = readWrites(nonFinite, finite);
    expect(read.value?.drawn.buffer).toEqual(transform);
    expect(read.value && multiMeshAabb(read.value, box)).toEqual(translatedBox);
  });

  it('declines a final non-finite buffer', () => {
    expect(readWrites(finite, nonFinite)).toMatchObject({ status: 'unavailable', reason: 'undecodable' });
  });

  it('keeps the direct buffer with an empty AABB when the override is cleared', () => {
    const read = readWrites(customAabb, finite, clearAabb);
    expect(read.value?.drawn.buffer).toEqual(transform);
    expect(read.value && multiMeshAabb(read.value, box)).toEqual(EMPTY_AABB);
  });

  it('settles a CPU transform write when the AABB override is cleared', () => {
    const transforms = 'transform_array = PackedVector3Array(1, 0, 0, 0, 1, 0, 0, 0, 1, 8, 3, -5)';
    const read = readWrites(customAabb, transforms, clearAabb);
    expect(read.value?.drawn.buffer).toEqual(transform);
    expect(read.value && multiMeshAabb(read.value, box)).toEqual(translatedBox);
  });
});
