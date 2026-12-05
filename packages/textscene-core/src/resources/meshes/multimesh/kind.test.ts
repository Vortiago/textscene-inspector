import { describe, expect, it, vi } from 'vitest';
import { centredAabb, EMPTY_AABB } from '../../../godot/math/aabb';
import { ddsFile } from '../../formats/image/dds.testkit';
import { createResourcePipeline } from '../../createResourcePipeline';
import { loaderServing } from '../../testing/servingResourceLoader';
import { loaderSnapshots } from '../../reading/loaderSnapshots';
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

  function readWrites(writes: readonly string[], layout = 'transform_format = 1', instanceCount = '1') {
    const scene = sceneTables(`[sub_resource type="BoxMesh" id="box"]
[sub_resource type="BoxMesh" id="replacement"]
[sub_resource type="MultiMesh" id="mm"]
${layout}
instance_count = ${instanceCount}
mesh = SubResource("box")
${writes.join('\n')}`);
    return staticSnapshot({}).read(nodeReference('SubResource("mm")', scene), MULTI_MESH);
  }

  it('keeps the buffer and its bounds when the instance count is set to the current count', () => {
    const read = readWrites([finite, 'instance_count = 1']);
    expect(read.value?.drawn.buffer).toEqual(transform);
    expect(read.value && multiMeshAabb(read.value, box)).toEqual(translatedBox);
  });

  it('allocates from a String instance count before the buffer write', () => {
    const read = readWrites([finite, 'instance_count = 1'], 'transform_format = 1', '"1"');
    expect(read.value?.drawn.buffer).toEqual(transform);
  });

  it('locks the transform format cast from a String before allocation', () => {
    const read = readWrites([finite, 'transform_format = 1'], 'transform_format = "1"');
    expect(read.value?.drawn.buffer).toEqual(transform);
  });

  it('keeps a 12-float buffer after a NodePath with an empty subname sets the color flag', () => {
    const read = readWrites(
      ['use_colors = false', finite],
      'transform_format = 1\nuse_colors = NodePath("a::b")'
    );
    expect(read.value?.drawn.usesColors).toBe(false);
    expect(read.value?.drawn.buffer).toEqual(transform);
  });

  it('locks the color layout cast from a declared resource before allocation', () => {
    const buffer = `buffer = PackedFloat32Array(${[...transform, 0.5, 0.25, 0.125, 1].join(', ')})`;
    const read = readWrites(
      ['use_colors = true', buffer],
      'transform_format = 1\nuse_colors = SubResource("box")'
    );
    expect(read.value?.drawn.usesColors).toBe(true);
    expect(read.value?.drawn.buffer?.subarray(12)).toEqual(new Float32Array([0.5, 0.25, 0.125, 1]));
  });

  it.each([
    'Array[float]([1, "x"])',
    'Array[SphereMesh]([SubResource("box")])',
    'Dictionary[String, int]({"key": "x"})',
    'Dictionary[int, int]({9007199254740992: Vector2(1, 2), 9007199254740993: 1})',
    'Dictionary[Variant, int]({PackedInt64Array(9007199254740992): Vector2(1, 2), PackedInt64Array(9007199254740993): 1})',
    'Dictionary[Variant, int]({PackedByteArray(9007199254740992): Vector2(1, 2), PackedByteArray(9007199254740993): 1})',
    'Dictionary[Variant, int]({RID(9007199254740992): Vector2(1, 2), RID(9007199254740993): 1})',
    'Dictionary[Variant, int]({RID(18455751272964292608.0): Vector2(1, 2), RID(9007199254740992): 1})',
    'Dictionary[Variant, int]({[Object(Resource,)]: Vector2(1, 2), [Object(Resource,)]: 1})',
    'Dictionary[Variant, int]({{"child": Object(Resource,)}: Vector2(1, 2), {"child": Object(Resource,)}: 1})',
    'Dictionary[Variant, int]({[9007199254740992]: Vector2(1, 2), [9007199254740993]: 1})',
  ])('keeps the buffer when the typed color flag %s loads empty', (value) => {
    const read = readWrites([finite], `transform_format = 1\nuse_colors = ${value}`);
    expect(read.value?.drawn.usesColors).toBe(false);
    expect(read.value?.drawn.buffer).toEqual(transform);
  });

  it.each([
    'Array[float]([1])',
    'Array[Variant]([1])',
    'Dictionary[String, int]({"key": "x", &"key": 1})',
    'Dictionary[int, int]({9007199254740993: Vector2(1, 2), 09007199254740993: 1})',
    'Dictionary[Variant, int]({PackedInt64Array(9007199254740993): Vector2(1, 2), PackedInt64Array(9007199254740993): 1})',
    'Dictionary[Variant, int]({[SubResource("box")]: Vector2(1, 2), [SubResource("box")]: 1})',
    'Dictionary[Variant, int]({[1, 2]: Vector2(1, 2), [1, 2]: 1})',
    'Dictionary[Variant, int]({RID(18446744073709549568.0): Vector2(1, 2), RID(-2048): 1})',
    'Dictionary[Variant, int]({RID(-1e400): Vector2(1, 2), RID(-9223372036854775808): 1})',
    'Dictionary[Variant, int]({RID(1e400): Vector2(1, 2), RID(): 1})',
  ])('keeps the color layout when the typed flag %s loads with a valid element', (value) => {
    const buffer = new Float32Array([...transform, 0.5, 0.25, 0.125, 1]);
    const read = readWrites(
      [`buffer = PackedFloat32Array(${buffer.join(', ')})`],
      `transform_format = 1\nuse_colors = ${value}`
    );
    expect(read.value?.drawn.usesColors).toBe(true);
    expect(read.value?.drawn.buffer).toEqual(buffer);
  });

  it.each([
    ['Dictionary[Dictionary, int]({{"k": 0, "k": 1}: "bad", {"k": 1}: 1})', true],
    ['Dictionary[Dictionary, int]({{"k": 0, "b": 2, "k": 1}: "bad", {"k": 1, "b": 2}: 1})', true],
    ['Dictionary[Dictionary, int]({{null:1,false:1}: "bad", {false:1,null:1}: 1})', true],
    ['Dictionary[Dictionary, int]({{1:1,RID(1):1}: "bad", {RID(1):1,1:1}: 1})', true],
    ['Dictionary[Dictionary, int]({{"Ab":1,"BA":1}: "bad", {"BA":1,"Ab":1}: 1})', true],
    ['Dictionary[Dictionary, int]({{null:[1],false:[1.0]}: "bad", {false:[1.0],null:[1]}: 1})', false],
    ['Dictionary[NodePath, int]({NodePath("a//b/"): "bad", NodePath("a/b"): 1})', true],
    ['Dictionary[Array, int]({Array[int]([9007199254740992.0]): "bad", [9007199254740992]: 1})', true],
    [
      'Dictionary[Array, int]({Array[PackedByteArray]([[9007199254740993]]): "bad", [PackedByteArray(1)]: 1})',
      true,
    ],
    [
      'Dictionary[Array, int]({Array[Color]([9007199254740993]): "bad", [Color(0,0,0,0.00392156862745098)]: 1})',
      true,
    ],
    [
      'Dictionary[Array, int]({Array[PackedInt32Array]([[4294967297.0]]): "bad", [PackedInt32Array(-2147483648)]: 1})',
      true,
    ],
    [
      'Dictionary[Array, int]({Array[PackedInt64Array]([["9007199254740993"]]): "bad", [PackedInt64Array(9007199254740993)]: 1})',
      true,
    ],
    [
      'Dictionary[Array, int]({Array[RID]([SubResource("box")]): "bad", Array[RID]([SubResource("replacement")]): 1})',
      false,
    ],
    [
      'Dictionary[Array, int]({Array[RID]([SubResource("box")]): "bad", Array[RID]([SubResource("box")]): 1})',
      true,
    ],
    ['Dictionary[Array, int]({Array[RID]([SubResource("box")]): "bad", [RID()]: 1})', false],
    ['Dictionary[Array, int]({Array[RID]([Object(Resource,)]): "bad", [RID()]: 1})', true],
    ['Dictionary[Array, int]({Array[RID]([null]): "bad", []: 1})', true],
    ['Dictionary[Dictionary, int]({{"k": 0, "k": 9}: "bad", {"k": 1}: 1})', false],
    ['Dictionary[Dictionary, int]({{"k": 1, "b": 2}: "bad", {"b": 2, "k": 1}: 1})', false],
    ['Dictionary[Array, int]({[{"k": 0, "k": 1}]: "bad", [{"k": 1}]: 1})', true],
    ['Dictionary[Dictionary, int]({{[{"a":0,"a":2}]:[{"b":0,"b":4}]}:"bad",{[{"a":2}]:[{"b":4}]}:1})', true],
    ['Dictionary[Dictionary, int]({{&"k": 1}: "bad", {"k": 1}: 1})', true],
    ['Dictionary[Dictionary, int]({{"k": &"text"}: "bad", {"k": "text"}: 1})', false],
    ['Dictionary[Array, int]({[&"text"]: "bad", ["text"]: 1})', false],
    ['Dictionary[Array, int]({Array[int]([7.8]): "bad", [7]: 1})', true],
    ['Dictionary[Array, int]({Array[int](["x"]): "bad", []: 1})', true],
    ['Dictionary[Array, int]({Array[Resource]([null]): "bad", [null]: 1})', true],
    ['Dictionary[Dictionary, int]({Dictionary[String,int]({&"k":2.8}): "bad", {"k":2}: 1})', true],
    ['Dictionary[Dictionary, int]({Dictionary[int,int]({1.1:5, 1.2:6}): "bad", {1:6}: 1})', true],
    ['Dictionary[Dictionary, int]({Dictionary[int,int]({1.1:"bad", 1.2:6}): "bad", {}: 1})', true],
    ['Dictionary[Dictionary, int]({{"k":Object(Resource,), "k":1}: "bad", {"k":1}: 1})', true],
    ['Dictionary[Array, int]({[nan]: "bad", [nan]: 1})', false],
    [
      'Dictionary[Array, int]({Array[PackedInt64Array]([[9007199254740993]]): "bad", [PackedInt64Array(9007199254740993)]: 1})',
      true,
    ],
    [
      'Dictionary[Array, int]({Array[PackedInt64Array]([[9007199254740993]]): "bad", [PackedInt64Array(9007199254740992)]: 1})',
      false,
    ],
  ])('uses the assigned nested dictionary key in %s', (literal, colored) => {
    const buffer = new Float32Array([...transform, 1, 1, 1, 1]);
    const result = readWrites(
      ['use_colors = true', `buffer = PackedFloat32Array(${buffer.join(', ')})`],
      `transform_format = 1\nuse_colors = ${literal}`
    );
    expect(result.value?.drawn.usesColors).toBe(colored);
    expect(result.value?.drawn.buffer).toEqual(colored ? buffer : null);
  });

  it.each([
    ['Array[SubResource("s")]([1])', false],
    ['Array[SubResource("s")]([SubResource("box")])', false],
    ['Array[SubResource("s")]([null])', true],
    ['Dictionary[String, SubResource("s")]({"key": 1})', false],
    ['Array[SubResource("box")]([1])', true],
    ['Array[SubResource("missing")]([1])', true],
  ])('uses the scoped container type for the color flag %s', (literal, colored) => {
    const buffer = colored ? new Float32Array([...transform, 1, 1, 1, 1]) : transform;
    const scene = sceneTables(`[sub_resource type="GDScript" id="s"]
script/source = "extends Resource"
[sub_resource type="BoxMesh" id="box"]
[sub_resource type="MultiMesh" id="mm"]
transform_format = 1
mesh = SubResource("box")
use_colors = false
use_colors = ${literal}
instance_count = 1
buffer = PackedFloat32Array(${buffer.join(', ')})`);
    const result = staticSnapshot({}).read(nodeReference('SubResource("mm")', scene), MULTI_MESH);
    expect(result.value?.drawn.usesColors).toBe(colored);
    expect(result.value?.drawn.buffer).toEqual(buffer);
  });

  it('keeps the preceding packed buffer when script assignment cannot be verified', () => {
    const scene = sceneTables(`[ext_resource type="Script" path="res://marker.gd" id="s"]
[sub_resource type="BoxMesh" id="box"]
[sub_resource type="MultiMesh" id="mm"]
transform_format = 1
mesh = SubResource("box")
instance_count = 1
${finite}
buffer = Array[ExtResource("s")]([1, 0, 0, -7.85, 0, 1, 0, 3, 0, 0, 1, -5])`);
    const result = staticSnapshot({}, { 'res://marker.gd': { isFailed: false } }).read(
      nodeReference('SubResource("mm")', scene),
      MULTI_MESH
    );
    expect(result.value?.drawn.buffer).toEqual(transform);
  });

  it('uses the class of the loaded file for a typed color flag', () => {
    const file = 'res://mesh.tres';
    const colored = new Float32Array([...transform, 0.5, 0.25, 0.125, 1]);
    const scene = sceneTables(`[ext_resource type="Resource" path="${file}" id="ext"]
[sub_resource type="MultiMesh" id="mm"]
transform_format = 1
use_colors = Array[BoxMesh]([ExtResource("ext")])
instance_count = 1
mesh = ExtResource("ext")
buffer = PackedFloat32Array(${colored.join(', ')})`);
    const ref = nodeReference('SubResource("mm")', scene);
    const read = staticSnapshot({ [file]: '[gd_resource type="BoxMesh" format=3]\n[resource]' }).read(
      ref,
      MULTI_MESH
    );
    expect(read.value?.drawn.usesColors).toBe(true);
    expect(read.value?.drawn.buffer).toEqual(colored);
  });

  it.each(['use_colors', 'use_custom_data'])(
    'rechecks a missing external %s before allocating',
    async (flag) => {
      const path = 'res://mesh.tres';
      const files: Record<string, string> = {};
      const loader = loaderServing(files);
      const source = loaderSnapshots(loader);
      const unsubscribe = source.subscribe(() => {});
      const scene = sceneTables(`[ext_resource type="Resource" path="${path}" id="ext"]
[sub_resource type="BoxMesh" id="box"]
[sub_resource type="MultiMesh" id="mm"]
transform_format = 1
mesh = SubResource("box")
${flag} = ExtResource("ext")
instance_count = 1
${finite}`);
      const ref = nodeReference('SubResource("mm")', scene);
      const read = () => {
        const answer = source.current().read(ref, MULTI_MESH);
        source.request();
        return answer.value?.drawn.buffer;
      };
      try {
        await vi.waitFor(() => expect(read()).toEqual(transform));
        files[path] = '[gd_resource type="BoxMesh" format=3]\n[resource]';
        loader.provideFile(path);
        await vi.waitFor(() => expect(read()).toBeNull());
        delete files[path];
        loader.provideFile(path);
        await vi.waitFor(() => expect(read()).toEqual(transform));
      } finally {
        unsubscribe();
      }
    }
  );

  it.each([
    ['Array[BoxMesh]([ExtResource("ext")])', false, false],
    ['Array[BoxMesh]([Resource("res://atlas.png")])', false, false],
    ['Array[Texture2D]([ExtResource("ext")])', true, false],
    ['Array[Texture2D]([Resource("atlas.png")])', true, false],
    ['Dictionary[Resource, Image]({ExtResource("ext"): ExtResource("ext")})', false, true],
  ])('uses the importer class in %s', async (literal, compatible, afterReimport) => {
    const path = 'res://atlas.png';
    const sidecar = `${path}.import`;
    const files: Record<string, string> = { [path]: '' };
    const { loader } = createResourcePipeline({ loadResource: async (address) => files[address] ?? null });
    const source = loaderSnapshots(loader);
    const unsubscribe = source.subscribe(() => {});
    const buffer = compatible ? new Float32Array([...transform, 1, 1, 1, 1]) : transform;
    const scene = sceneTables(`[ext_resource type="Resource" path="${path}" id="ext"]
[sub_resource type="BoxMesh" id="box"]
[sub_resource type="MultiMesh" id="mm"]
transform_format = 1
mesh = SubResource("box")
use_colors = ${literal}
instance_count = 1
buffer = PackedFloat32Array(${buffer.join(', ')})`);
    const ref = nodeReference('SubResource("mm")', scene);
    const read = () => {
      const answer = source.current().read(ref, MULTI_MESH);
      source.request();
      return answer.value?.drawn;
    };
    try {
      await vi.waitFor(() => {
        expect(read()?.usesColors).toBe(compatible);
        expect(read()?.buffer).toEqual(buffer);
      });
      files[sidecar] = '[remap]\nimporter="texture"\ntype="CompressedTexture2D"\n';
      loader.provideFile(sidecar);
      await vi.waitFor(() =>
        expect(loader.loadOutcomes.getCached(path)).toMatchObject({ resourceType: 'CompressedTexture2D' })
      );
      expect(read()?.usesColors).toBe(compatible);
      files[sidecar] = '[remap]\nimporter="image"\ntype="Image"\n';
      loader.provideFile(sidecar);
      await vi.waitFor(() => expect(read()?.usesColors).toBe(afterReimport));
    } finally {
      unsubscribe();
    }
  });

  it.each([
    ['strings.po', 'Translation', 'Translation', true],
    ['strings.po', 'Translation', 'Mesh', false],
    ['texture.ktx', 'Texture2D', 'ImageTexture', true],
    ['texture.ktx2', 'Texture2D', 'Mesh', false],
  ])('checks a native %s declared as %s in Array[%s]', (file, declared, actual, accepted) => {
    const path = `res://${file}`;
    const scene = sceneTables(`[ext_resource type="${declared}" path="${path}" id="ext"]
[sub_resource type="BoxMesh" id="box"]
[sub_resource type="MultiMesh" id="mm"]
transform_format = 1
mesh = SubResource("box")
use_colors = Array[${actual}]([ExtResource("ext")])
instance_count = 1
buffer = PackedFloat32Array(${[...transform, 1, 1, 1, 1].join(', ')})`);
    const read = staticSnapshot({}, { [path]: { isFailed: false } }).read(
      nodeReference('SubResource("mm")', scene),
      MULTI_MESH
    );
    expect(read.value?.drawn.usesColors).toBe(accepted);
    expect(read.value?.drawn.buffer?.length ?? 0).toBe(accepted ? 16 : 0);
  });

  it('checks the native DDS class before packing a typed color flag', async () => {
    const path = 'res://native.dds';
    const files: Record<string, string | ArrayBuffer> = { [path]: ddsFile() };
    const { loader } = createResourcePipeline({
      loadResource: async (file, _type, maxBytes) => {
        const data = files[file];
        return data instanceof ArrayBuffer ? data.slice(0, maxBytes) : (data ?? null);
      },
    });
    const source = loaderSnapshots(loader);
    const unsubscribe = source.subscribe(() => {});
    const readFlag = (type: string, buffer: Float32Array) => {
      const scene = sceneTables(`[ext_resource type="Texture2D" path="${path}" id="tex"]
[sub_resource type="BoxMesh" id="box"]
[sub_resource type="MultiMesh" id="mm"]
transform_format = 1
mesh = SubResource("box")
use_colors = Array[${type}]([ExtResource("tex")])
instance_count = 1
buffer = PackedFloat32Array(${buffer.join(', ')})`);
      const ref = nodeReference('SubResource("mm")', scene);
      return () => {
        const read = source.current().read(ref, MULTI_MESH);
        source.request();
        return read.value?.drawn;
      };
    };
    const colored = new Float32Array([...transform, 1, 1, 1, 1]);
    const mesh = readFlag('Mesh', transform);
    const image = readFlag('ImageTexture', colored);
    try {
      await vi.waitFor(() => expect(mesh()).toMatchObject({ usesColors: false, buffer: transform }));
      await vi.waitFor(() => expect(image()).toMatchObject({ usesColors: true, buffer: colored }));
      files[path] = ddsFile(0xfe00);
      loader.provideFile(path);
      await vi.waitFor(() => expect(image()).toMatchObject({ usesColors: false, buffer: null }));
      const sidecar = `${path}.import`;
      files[sidecar] = '[remap]\nimporter="texture"\ntype="ImageTexture"\n';
      loader.provideFile(sidecar);
      await vi.waitFor(() => expect(image()).toMatchObject({ usesColors: true, buffer: colored }));
      delete files[sidecar];
      loader.provideFile(sidecar);
      await vi.waitFor(() => expect(image()).toMatchObject({ usesColors: false, buffer: null }));
    } finally {
      unsubscribe();
    }
  });

  it.each([
    ['Resource', 'Texture2D', 'ExtResource("second")', false],
    ['Resource', 'Texture2D', 'Resource("res://flat.dds")', false],
    ['Texture2D', 'Resource', 'ExtResource("second")', true],
  ])('uses the first DDS loader hint %s before %s for %s', async (first, second, literal, loads) => {
    const path = 'res://flat.dds';
    const dds = ddsFile();
    const { loader } = createResourcePipeline({ loadResource: async (file) => (file === path ? dds : null) });
    const source = loaderSnapshots(loader);
    const stop = source.subscribe(() => {});
    const scene = sceneTables(`[ext_resource type="${first}" path="${path}" id="first"]
[ext_resource type="${second}" path="${path}" id="second"]
[sub_resource type="MultiMesh" id="mm"]
use_colors = Array[ImageTexture]([${literal}])
instance_count = 1`);
    const ref = nodeReference('SubResource("mm")', scene);
    try {
      await vi.waitFor(() => {
        const read = source.current().read(ref, MULTI_MESH);
        source.request();
        expect(read.status).toBe(loads ? 'loaded' : 'unavailable');
        if (loads) expect(read.value?.drawn.usesColors).toBe(true);
      });
    } finally {
      stop();
    }
  });

  it('uses a finite buffer that overwrites a non-finite buffer', () => {
    const read = readWrites([nonFinite, finite]);
    expect(read.value?.drawn.buffer).toEqual(transform);
    expect(read.value && multiMeshAabb(read.value, box)).toEqual(translatedBox);
  });

  it('declines a final non-finite buffer', () => {
    expect(readWrites([finite, nonFinite])).toMatchObject({ status: 'unavailable', reason: 'undecodable' });
  });

  it('keeps a finite buffer when a valid Variant has the wrong slot type', () => {
    const wrongType = 'buffer = "ignored"';
    expect(readWrites([wrongType, finite, wrongType]).value?.drawn.buffer).toEqual(transform);
  });

  it.each([
    ['Array[int]([1, 0, 0, 8.75, 0, 1, 0, 3, 0, 0, 1, -5])', 8],
    ['[1, 0, 0, 8.75, 0, 1, 0, 3, 0, 0, 1, -5]', 8.75],
    ['Array[int]([1, 0, 0, "9", 0, 1, 0, 3, 0, 0, 1, -5])', 32],
  ])('assigns %s before packing the buffer', (raw, x) => {
    const previous = 'buffer = PackedFloat32Array(1, 0, 0, 32, 0, 1, 0, 3, 0, 0, 1, -5)';
    expect(readWrites([previous, `buffer = ${raw}`]).value?.drawn.buffer?.[3]).toBe(x);
  });

  it.each(['nan', 'inf', '1e30'])('packs Godot’s int64 result for an out-of-range FLOAT %s', (number) => {
    for (const raw of [
      `Array[int]([1,0,0,${number},0,1,0,3,0,0,1,-5])`,
      `PackedInt64Array(1,0,0,${number},0,1,0,3,0,0,1,-5)`,
    ]) {
      expect(readWrites([`buffer = ${raw}`]).value?.drawn.buffer?.[3]).toBe(-(2 ** 63));
    }
  });

  it('casts the legacy transform vectors to the declared integer type before packing', () => {
    const vectors = 'Vector3(1,0,0), Vector3(0,1,0), Vector3(0,0,1), Vector3(8.75,3,-5.75)';
    const read = readWrites([`transform_array = Array[Vector3i]([${vectors}])`]);
    expect(read.value?.drawn.buffer).toEqual(transform);
  });

  it('packs the int32 minimum for a Vector3i component beyond the signed range', () => {
    const vectors = 'Vector3(1,0,0), Vector3(0,1,0), Vector3(0,0,1), Vector3(1e30,3,-5)';
    expect(readWrites([`transform_array = Array[Vector3i]([${vectors}])`]).value?.drawn.buffer?.[3]).toBe(
      -(2 ** 31)
    );
  });

  it('retains the buffer when its typed array rejects an incompatible scene resource', () => {
    const refs = Array<string>(12).fill('SubResource("box")').join(', ');
    expect(readWrites([finite, `buffer = Array[SphereMesh]([${refs}])`]).value?.drawn.buffer).toEqual(
      transform
    );
  });

  it('loads a replacement buffer cast from another packed array type', () => {
    const replacement = 'buffer = PackedFloat64Array(1, 0, 0, 20, 0, 1, 0, 3, 0, 0, 1, -5)';
    const read = readWrites([finite, replacement]);
    expect(read.value?.drawn.buffer?.[3]).toBe(20);
  });

  it.each([
    'PackedVector3Array(1, 0, 0, 0, 1, 0, 0, 0, 1, nan, 3, -5)',
    '[Vector3(1, 0, 0), Vector3(0, 1, 0), Vector3(0, 0, 1), Vector3(nan, 3, -5)]',
    'Array[Vector3]([Vector3(1, 0, 0), Vector3(0, 1, 0), Vector3(0, 0, 1), Vector3(nan, 3, -5)])',
  ])('overwrites a non-finite legacy transform written as %s', (previous) => {
    const transforms = 'transform_array = PackedVector3Array(1, 0, 0, 0, 1, 0, 0, 0, 1, 8, 3, -5)';
    const read = readWrites([`transform_array = ${previous}`, transforms]);
    expect(read.value?.drawn.buffer).toEqual(transform);
    expect(read.value && multiMeshAabb(read.value, box)).toEqual(translatedBox);
  });

  it('overwrites a non-finite legacy 2D transform', () => {
    const read = readWrites(
      [
        'transform_2d_array = PackedVector2Array(1, 0, 0, 1, nan, 3)',
        'transform_2d_array = PackedVector2Array(1, 0, 0, 1, 8, 3)',
      ],
      'transform_format = 0'
    );
    expect(read.value?.drawn.buffer).toEqual(new Float32Array([1, 0, 0, 8, 0, 1, 0, 3]));
  });

  it.each([
    ['color_array', 'use_colors'],
    ['custom_data_array', 'use_custom_data'],
  ])('overwrites a non-finite legacy %s', (property, flag) => {
    const read = readWrites(
      [`${property} = PackedColorArray(nan, 0, 0, 1)`, `${property} = PackedColorArray(1, 0, 0, 1)`],
      `${flag} = true`
    );
    expect(read.value?.drawn.buffer?.subarray(8)).toEqual(new Float32Array([1, 0, 0, 1]));
  });

  it('keeps the direct buffer with an empty AABB when the override is cleared', () => {
    const read = readWrites([customAabb, finite, clearAabb]);
    expect(read.value?.drawn.buffer).toEqual(transform);
    expect(read.value && multiMeshAabb(read.value, box)).toEqual(EMPTY_AABB);
  });

  it.each([
    ['SubResource( "box" )', EMPTY_AABB],
    ['SubResource("replacement")', translatedBox],
  ])('updates bounds after clearing an override when the mesh becomes %s', (mesh, expectedAabb) => {
    const read = readWrites([customAabb, finite, clearAabb, `mesh = ${mesh}`]);
    expect(read.value && multiMeshAabb(read.value, box)).toEqual(expectedAabb);
  });

  it('settles a CPU transform write when the AABB override is cleared', () => {
    const transforms = 'transform_array = PackedVector3Array(1, 0, 0, 0, 1, 0, 0, 0, 1, 8, 3, -5)';
    const read = readWrites([customAabb, transforms, clearAabb]);
    expect(read.value?.drawn.buffer).toEqual(transform);
    expect(read.value && multiMeshAabb(read.value, box)).toEqual(translatedBox);
  });
});
