import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { vec3 } from 'three/tsl';
import type { TextureNode } from 'three/webgpu';
import {
  captureGi,
  lightmapGi,
  lightmapWords,
  NO_GI,
  prepareLightmapTextures,
  visitLightmapTextures,
  bindLightmapTextures,
  type LightmapSource,
} from './lightmaps.js';

function lightmap(fields: Partial<LightmapSource> = {}): LightmapSource {
  return {
    transform: new THREE.Matrix4(),
    textureWidth: 256,
    textureHeight: 128,
    exposureNormalization: 0.5,
    shadowmaskMode: 2,
    usesSphericalHarmonics: false,
    ...fields,
  };
}

const floatsOf = (words: Uint32Array) => new Float32Array(words.buffer);

describe("the lightmaps buffer, as Godot's std140 Lightmap (scene_forward_clustered_inc.glsl)", () => {
  it('lays the normal basis, the texture size, the exposure and the shadowmask mode out', () => {
    const words = lightmapWords([lightmap()], new THREE.Matrix4());
    const floats = floatsOf(words);

    expect(words).toHaveLength(16);
    expect([...floats.slice(0, 12)]).toEqual([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0]);
    expect([...floats.slice(12, 15)]).toEqual([256, 128, 0.5]);
    expect(words[15]).toBe(2);
  });

  it("maps a view normal into the LightmapGI's space (render_forward_clustered.cpp:1213-1215)", () => {
    const turned = new THREE.Matrix4().makeRotationY(Math.PI / 2);
    const camera = new THREE.Matrix4().makeRotationX(Math.PI / 2);
    const floats = floatsOf(lightmapWords([lightmap({ transform: turned })], camera));

    const toLightmap = new THREE.Matrix3().set(
      floats[0]!,
      floats[4]!,
      floats[8]!,
      floats[1]!,
      floats[5]!,
      floats[9]!,
      floats[2]!,
      floats[6]!,
      floats[10]!
    );
    const viewNormal = new THREE.Vector3(0, 0, 1);
    const worldNormal = viewNormal.clone().transformDirection(camera);
    const expected = worldNormal.transformDirection(turned.clone().invert());
    expect(viewNormal.applyMatrix3(toLightmap).distanceTo(expected)).toBeLessThan(1e-6);
  });

  it('lays each lightmap after the last', () => {
    const words = lightmapWords([lightmap(), lightmap({ textureWidth: 64 })], new THREE.Matrix4());

    expect(floatsOf(words)[16 + 12]).toBe(64);
  });
});

describe("an instance's lightmap words (render_forward_clustered.cpp:985-1003)", () => {
  const draw = { index: 3, slice: 2, uvScale: { x: 0.25, y: 0.5, width: 0.5, height: 0.25 } };

  it('sets the lightmap flag, the slice over the index, and the UV2 rectangle', () => {
    const gi = lightmapGi({ ...draw, usesSphericalHarmonics: false });

    expect(gi.flags).toBe(1 << 8);
    expect(gi.offset).toBe((2 << 16) | 3);
    expect(gi.lightmapUvScale).toEqual([0.25, 0.5, 0.5, 0.25]);
  });

  it('sets the spherical harmonics flag for a directional bake', () => {
    expect(lightmapGi({ ...draw, usesSphericalHarmonics: true }).flags).toBe((1 << 8) | (1 << 9));
  });

  it("sets the capture flag and the capture's index for a dynamic instance's SH", () => {
    expect([captureGi(5).flags, captureGi(5).offset]).toEqual([1 << 7, 5]);
  });

  it('holds no flags and an offset of all ones without a lightmap', () => {
    expect([NO_GI.flags, NO_GI.offset]).toEqual([0, 0xffffffff]);
  });
});

describe('the lightmap texture nodes', () => {
  it('visits each drawn texture once across all the slots for an instance', () => {
    const textures = new Map<string, TextureNode>();
    const light = new THREE.DataArrayTexture();
    const mask = new THREE.DataArrayTexture();
    prepareLightmapTextures(textures);
    bindLightmapTextures(textures, light, mask);
    const actual: THREE.Texture[] = [];
    visitLightmapTextures(textures, (node) => actual.push(node.value));
    expect(actual).toHaveLength(2);
    expect(actual).toContain(light);
    expect(actual).toContain(mask);
  });

  it('skips textures when the template has no lightmaps', () => {
    const actual: TextureNode[] = [];
    visitLightmapTextures(new Map(), (node) => actual.push(node));
    expect(actual).toEqual([]);
  });

  it('propagates the read error and visits both textures on the next call', () => {
    const textures = new Map<string, TextureNode>();
    prepareLightmapTextures(textures);
    const failure = new Error('The host stopped the read');
    expect(() =>
      visitLightmapTextures(textures, () => {
        throw failure;
      })
    ).toThrow(failure);
    const read = new Set<TextureNode>();
    visitLightmapTextures(textures, (node) => read.add(node));
    expect(read.size).toBe(2);
  });

  it('read at the UV the shader gives, with no matrix three updates each draw', () => {
    const textures = new Map<string, TextureNode>();
    prepareLightmapTextures(textures);
    const [lightmap] = textures.values();

    expect(lightmap!.sample(vec3(0.5, 0.5, 0) as never).updateMatrix).toBe(false);
  });
});
