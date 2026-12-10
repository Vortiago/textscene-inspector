import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { instanceWords, transposed3x4 } from './instanceData.js';
import { lightmapGi } from './lightmaps.js';

const floatsOf = (words: Uint32Array) => new Float32Array(words.buffer);

const moved = () =>
  new THREE.Matrix4().compose(new THREE.Vector3(1, 2, 3), new THREE.Quaternion(), new THREE.Vector3(2, 2, 2));

describe('transposed3x4', () => {
  it('writes the first three rows, each with its lane of the origin last', () => {
    expect(transposed3x4(moved())).toEqual([2, 0, 0, 1, 0, 2, 0, 2, 0, 0, 2, 3]);
  });
});

describe('instanceWords', () => {
  it('writes the transform twice, as this frame and the last, and a surface box of size 1', () => {
    const floats = floatsOf(instanceWords({ world: moved(), layers: 1 }));
    expect([...floats.slice(0, 12)]).toEqual([...floats.slice(28, 40)]);
    expect([...floats.slice(12, 20)]).toEqual([0, 0, 0, 0, 1, 1, 1, 0]);
  });

  it('writes an opaque fade, no instance uniforms and the first layer', () => {
    const words = instanceWords({ world: moved(), layers: 1 });
    expect([words[24], words[25], words[27]]).toEqual([0xff000000, 0xffffffff, 1]);
  });

  it('writes an offset of all ones and no lightmap rectangle with no lightmap', () => {
    const words = instanceWords({ world: moved(), layers: 1 });
    expect(words[26]).toBe(0xffffffff);
    expect([...floatsOf(words).slice(40, 44)]).toEqual([0, 0, 0, 0]);
  });

  it("writes a lightmap's flags, offset and UV2 rectangle", () => {
    const gi = lightmapGi({
      index: 1,
      slice: 3,
      uvScale: { x: 0.5, y: 0, width: 0.5, height: 1 },
      usesSphericalHarmonics: false,
    });
    const words = instanceWords({ world: moved(), layers: 1, gi });
    expect([words[24]! & (1 << 8), words[26]]).toEqual([1 << 8, (3 << 16) | 1]);
    expect([...floatsOf(words).slice(40, 44)]).toEqual([0.5, 0, 0.5, 1]);
  });

  it("writes a faded instance's alpha as its truncated byte", () => {
    expect(instanceWords({ world: moved(), layers: 1, fade: 0.5 })[24]! >>> 24).toBe(127);
  });

  it("writes the location of the instance's uniforms in the global buffer", () => {
    expect(instanceWords({ world: moved(), layers: 1, instanceUniforms: 32 })[25]).toBe(32);
  });

  it('sets the non-uniform scale bit when one axis is under 0.9 of the largest', () => {
    const squashed = new THREE.Matrix4().makeScale(1, 0.8, 1);
    expect(instanceWords({ world: squashed, layers: 1 })[24]! & (1 << 4)).toBe(1 << 4);
    expect(
      instanceWords({ world: new THREE.Matrix4().makeScale(1, 0.95, 1), layers: 1 })[24]! & (1 << 4)
    ).toBe(0);
  });

  it("marks a particle's instance and holds its trail steps (`render_forward_clustered.cpp:4350-4358`)", () => {
    const flags = instanceWords({ world: moved(), layers: 1, particleTrailSteps: 6 })[24]!;
    expect([flags & (1 << 11), (flags >>> 16) & 0xff]).toEqual([1 << 11, 6]);
  });

  it('leaves the particle bit and the trail steps clear on a plain instance', () => {
    expect(instanceWords({ world: moved(), layers: 1 })[24]! & 0x00ff0800).toBe(0);
  });
});
