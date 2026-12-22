/**
 * The LightmapGIData decode, from a bake Godot wrote and from the `.tres` text Godot writes for a
 * LightmapGIData. Each default and refusal cites `scene/3d/lightmap_gi.h` or `lightmap_gi.cpp`.
 */

import { describe, expect, it } from 'vitest';
import type { ParsedResource } from '../../parser/parsedResource';
import { parseBinaryResource } from '../formats/binaryresource/parse';
import '../formats/binaryresource/index';
import { ragdollBytes } from '../testing/ragdollDemo';
import { EMPTY_AABB } from '../../godot/math/aabb';
import { snapshotOver } from '../reading';
import { loadedValue, sceneTables } from '../reading/reading.testkit';
import { nodeReference } from '../reading/scopedReference';
import { staticSnapshot } from '../reading/staticSnapshot.testkit';
import { LIGHTMAP_GI_DATA } from './kind';

const DATA_FILE_SCENE = '[ext_resource type="LightmapGIData" path="res://data.tres" id="data"]';

/** A `.tres` LightmapGIData whose `[resource]` body is `body`, after `tables`. */
function decodeText(
  body: string,
  tables = '[ext_resource type="CompressedTexture2DArray" path="res://bake.exr" id="1_tex"]\n' +
    '[ext_resource type="CompressedTexture2DArray" path="res://bake_shadow.png" id="2_mask"]'
) {
  const text = `[gd_resource type="LightmapGIData" format=3]\n\n${tables}\n\n[resource]\n${body}\n`;
  return loadedValue(LIGHTMAP_GI_DATA, 'ExtResource("data")', DATA_FILE_SCENE, { 'res://data.tres': text });
}

/** A `probe_data` Dictionary with bounds of size 2, `points` and the nine `sh` colours of each of `pointCount` points. */
function probeData(points: string, pointCount = 0, shColours = pointCount * 9): string {
  return (
    'probe_data = {\n"bounds": AABB(-1, -1, -1, 2, 2, 2), "points": ' +
    points +
    ', "tetrahedra": PackedInt32Array(), "bsp": PackedInt32Array(), "sh": PackedColorArray(' +
    Array(shColours * 4)
      .fill(0)
      .join(', ') +
    '), ' +
    '"interior": false, "baked_exposure": 1.0\n}'
  );
}

/** One user's `user_data`, as Godot writes it. */
const ONE_USER = 'user_data = [NodePath("../Mesh"), Rect2(0, 0, 1, 1), 0, -1]';

describe('the LightmapGIData of the ragdoll bake', () => {
  const bake = async () => {
    const parsed: ParsedResource = await parseBinaryResource(ragdollBytes('ragdoll_physics.lmbake'));
    const scene = sceneTables(
      '[ext_resource type="LightmapGIData" path="res://ragdoll_physics.lmbake" id="data"]'
    );
    const read = snapshotOver({ getCached: () => parsed }).read(
      nodeReference('ExtResource("data")', scene),
      LIGHTMAP_GI_DATA
    );
    if (read.status !== 'loaded') throw new Error(`expected the bake to load, got ${read.status}`);
    return read.value;
  };

  it('reads each baked user: its node path, its rect in the atlas, its slice and its sub-instance', async () => {
    const [user] = (await bake()).users;
    expect(user).toEqual({
      path: '../StaticBody3D/CSGBakedMeshInstance3D',
      uvScale: { x: 0.00024414063, y: 0.00024414063, width: 0.7597656, height: 0.5371094 },
      sliceIndex: 0,
      subInstance: -1,
    });
  });

  it('resolves each lightmap texture to the path its external resource names', async () => {
    expect((await bake()).lightmapTextures).toEqual(['res://ragdoll_physics.exr']);
  });

  it('reads no shadowmask textures from a bake that saved none', async () => {
    expect((await bake()).shadowmaskTextures).toEqual([]);
  });

  it('reads the capture bounds the renderer culls the lightmap by', async () => {
    expect((await bake()).bounds).toEqual({
      position: { x: -8.023788, y: -0.6158713, z: -8.023788 },
      size: { x: 16.047577, y: 8.023788, z: 16.047577 },
    });
  });
});

describe('a LightmapGIData written as text', () => {
  it('reads the typed array Godot writes for the lightmap textures', () => {
    expect(
      decodeText('lightmap_textures = Array[TextureLayered]([ExtResource("1_tex")])').lightmapTextures
    ).toEqual(['res://bake.exr']);
  });

  it('reads the lightmap textures an older bake spells `light_textures`, which the setter hands on', () => {
    expect(decodeText('light_textures = [ExtResource("1_tex")]').lightmapTextures).toEqual([
      'res://bake.exr',
    ]);
  });

  it('reads the typed array Godot writes for the shadowmask textures', () => {
    expect(
      decodeText('shadowmask_textures = Array[TextureLayered]([ExtResource("2_mask")])').shadowmaskTextures
    ).toEqual(['res://bake_shadow.png']);
  });

  it('reads no shadowmask textures from a bake with none, which Godot draws as no shadowmask (edge case)', () => {
    expect(decodeText('lightmap_textures = [ExtResource("1_tex")]').shadowmaskTextures).toEqual([]);
  });

  it('simplifies a texture path as Godot simplifies every resource path', () => {
    const tables = '[ext_resource type="CompressedTexture2DArray" path="res:///bakes//bake.exr" id="1_tex"]';
    expect(decodeText('lightmap_textures = [ExtResource("1_tex")]', tables).lightmapTextures).toEqual([
      'res://bakes/bake.exr',
    ]);
  });

  it("resolves a texture's ExtResource in the data file's table, not the scene's", () => {
    const text =
      '[gd_resource type="LightmapGIData" format=3]\n\n' +
      '[ext_resource type="CompressedTexture2DArray" path="res://file-bake.exr" id="1"]\n\n' +
      '[resource]\nlightmap_textures = [ExtResource("1")]\n';
    const scene = sceneTables(
      '[ext_resource type="CompressedTexture2DArray" path="res://scene-bake.exr" id="1"]\n' +
        '[ext_resource type="LightmapGIData" path="res://data.tres" id="data"]'
    );
    const read = staticSnapshot({ 'res://data.tres': text }).read(
      nodeReference('ExtResource("data")', scene),
      LIGHTMAP_GI_DATA
    );
    expect(read.value?.lightmapTextures).toEqual(['res://file-bake.exr']);
  });

  it('keeps a TextureLayered saved as a resource file, and waits for no file to read it', () => {
    const tables = '[ext_resource type="Texture2DArray" path="res://layers.res" id="1_layers"]';
    expect(decodeText('lightmap_textures = [ExtResource("1_layers")]', tables).lightmapTextures).toEqual([
      'res://layers.res',
    ]);
  });

  it('leaves out a texture that names an unknown id or a resource built into the file (edge case)', () => {
    const tables = '[sub_resource type="Texture2DArray" id="inline"]';
    expect(
      decodeText('lightmap_textures = [SubResource("inline"), ExtResource("404")]', tables).lightmapTextures
    ).toEqual([]);
  });

  it('reads a BOOL slice as the int the Variant converts it to (edge case)', () => {
    const { users } = decodeText('user_data = [NodePath("../A"), Rect2(0, 0, 1, 1), true, -1]');
    expect(users.map(({ sliceIndex }) => sliceIndex)).toEqual([1]);
  });

  it('gives each user its own slice', () => {
    const { users } = decodeText(
      'user_data = [NodePath("../A"), Rect2(0, 0, 0.5, 0.5), 0, -1, NodePath("../B"), Rect2(0, 0, 0.25, 0.5), 1, -1]'
    );
    expect(users.map(({ path, sliceIndex }) => [path, sliceIndex])).toEqual([
      ['../A', 0],
      ['../B', 1],
    ]);
  });

  it('keeps no user when the array is not whole groups of four, as `_set_user_data` refuses it', () => {
    expect(decodeText('user_data = [NodePath("../A"), Rect2(0, 0, 1, 1), 0]').users).toEqual([]);
  });

  it('reads spherical harmonics as off when the file leaves it out, the default in lightmap_gi.h:63', () => {
    expect(decodeText('').usesSphericalHarmonics).toBe(false);
  });

  it('reads spherical harmonics as on when the file sets it', () => {
    expect(decodeText('uses_spherical_harmonics = true').usesSphericalHarmonics).toBe(true);
  });

  it('reads the capture probes and the interior flag the dynamic instances tap', () => {
    const data = decodeText(
      probeData('[Vector3(0, 0, 0)]', 1).replace('"interior": false', '"interior": true')
    );

    expect(data.captureProbes?.points).toEqual(new Float32Array([0, 0, 0]));
    expect(data.interior).toBe(true);
  });

  it('reads an exterior with no probes from data with no probe data', () => {
    const data = decodeText('');

    expect([data.captureProbes, data.interior]).toEqual([null, false]);
  });

  it('reads no capture bounds from data with no probe data, as LightmapGIData starts with none', () => {
    expect(decodeText('').bounds).toEqual(EMPTY_AABB);
  });

  it('reads the capture bounds from points in the Array spelling the PackedVector3Array slot converts', () => {
    expect(decodeText(probeData('[Vector3(0, 0, 0)]', 1)).bounds.size).toEqual({ x: 2, y: 2, z: 2 });
  });

  it('reads no capture bounds from probe data with no points, which set_capture_data drops', () => {
    expect(decodeText(probeData('PackedVector3Array()')).bounds).toEqual(EMPTY_AABB);
  });

  it('reads no capture bounds from probe data missing a field, which _set_probe_data refuses (error case)', () => {
    expect(
      decodeText(probeData('PackedVector3Array(0, 0, 0)').replace('"bsp": PackedInt32Array(), ', '')).bounds
    ).toEqual(EMPTY_AABB);
  });

  it('reads no capture bounds from probe data whose sh is not nine colours per point, which set_capture_data refuses (error case)', () => {
    expect(decodeText(probeData('[Vector3(0, 0, 0)]', 1, 8)).bounds).toEqual(EMPTY_AABB);
  });

  it('reads the baked exposure 1 from probe data whose sh is not nine colours per point (error case)', () => {
    const data = probeData('[Vector3(0, 0, 0)]', 1, 8).replace(
      '"baked_exposure": 1.0',
      '"baked_exposure": 4.0'
    );
    expect(decodeText(data).bakedExposure).toBe(1);
  });

  it('reads the exposure the bake ran at from probe data, which a camera attributes scene divides out', () => {
    expect(
      decodeText(probeData('[Vector3(0, 0, 0)]', 1).replace('"baked_exposure": 1.0', '"baked_exposure": 2.5'))
        .bakedExposure
    ).toBe(2.5);
  });

  it('reads the baked exposure of probe data with no points, which set_capture_data stores whole (lightmap_gi.cpp:236)', () => {
    const data = probeData('PackedVector3Array()').replace('"baked_exposure": 1.0', '"baked_exposure": 0.5');
    expect(decodeText(data).bakedExposure).toBe(0.5);
  });

  it('starts at the baked exposure 1 without probe data, as LightmapGIData does (lightmap_gi.h:70)', () => {
    expect(decodeText('').bakedExposure).toBe(1);
  });

  it('reads the baked exposure 1 from probe data missing a field, which _set_probe_data refuses (error case)', () => {
    const data = probeData('PackedVector3Array(0, 0, 0)').replace('"bsp": PackedInt32Array(), ', '');
    expect(decodeText(data.replace('"baked_exposure": 1.0', '"baked_exposure": 4.0')).bakedExposure).toBe(1);
  });

  it('keeps the users of directional data in the packed format a 4.x bake writes', () => {
    const body = 'uses_spherical_harmonics = true\n_uses_packed_directional = true\n' + ONE_USER;
    expect(decodeText(body).users).toHaveLength(1);
  });

  it('assigns no user from directional data in the old unpacked format, which LightmapGI refuses', () => {
    expect(decodeText('uses_spherical_harmonics = true\n' + ONE_USER).users).toEqual([]);
  });
});
