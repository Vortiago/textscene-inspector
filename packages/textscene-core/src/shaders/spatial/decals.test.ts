import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { DecalMap, DecalSource } from './decalOrder.js';
import { DecalBuffer } from './decals.js';
import { DECAL_DATA_WORDS } from '../../godot/rendering/lightData.js';

const RECT = { x: 0.25, y: 0.5, width: 0.125, height: 0.0625 };

function decal(
  at: THREE.Vector3,
  look: Partial<DecalSource['look']> = {},
  maps: readonly DecalMap[] = ['albedo']
): DecalSource {
  return {
    matrixWorld: new THREE.Matrix4().makeTranslation(at.x, at.y, at.z),
    look: {
      size: { x: 2, y: 4, z: 2 },
      modulate: { r: 1, g: 1, b: 1, a: 0.5 },
      albedo_mix: 0.75,
      emission_energy: 2,
      normal_fade: 0.25,
      upper_fade: 0.3,
      lower_fade: 0.4,
      cull_mask: 0xfffff,
      distance_fade_enabled: false,
      distance_fade_begin: 40,
      distance_fade_length: 10,
      sorting_offset: 0,
      ...look,
    },
    mapRect: (map) => (maps.includes(map) ? RECT : null),
  };
}

/** A camera at the origin looking down -Z. */
const cameraWorld = new THREE.Matrix4();

function packed(decals: readonly DecalSource[], camera = cameraWorld) {
  const buffer = new DecalBuffer();
  buffer.pack(decals, camera);
  return buffer;
}

const floatsOf = (buffer: DecalBuffer) => new Float32Array(buffer.words.slice().buffer);

describe("the decals buffer, as Godot's DecalData (light_data_inc.glsl)", () => {
  it('keeps the outer decal rows when a map read packs another view', () => {
    const origin = decal(new THREE.Vector3(1, 0, -4), {}, ['albedo', 'normal']);
    const other = decal(new THREE.Vector3(-3, 0, -6));
    const inside = new DecalBuffer();
    const rotated = new THREE.Matrix4().makeRotationX(0.4).setPosition(100, 0, 0);
    const expected = packed([origin, other]);
    const nested = {
      ...origin,
      mapRect(map: DecalMap) {
        if (map === 'orm') inside.pack([other], rotated);
        return origin.mapRect(map);
      },
    };
    const actual = packed([nested, other]);
    expect(inside.words.length).toBeGreaterThan(0);
    expect(actual.words).toEqual(expected.words);
    expect(actual.pack([nested, other], cameraWorld)).toBe(false);
  });

  it('reuses the typed array when the row count stays the same and detects a change to the last word', () => {
    const far = new THREE.Vector3(1, 0, -8);
    const near = decal(new THREE.Vector3(0, 0, -2));
    const buffer = packed([near, decal(far)]);
    const before = buffer.words;
    expect(buffer.pack([near, decal(far, { normal_fade: 1 })], cameraWorld)).toBe(true);
    expect(buffer.words).toBe(before);
    expect(floatsOf(buffer).at(-1)).toBe(1);
    expect(buffer.pack([], cameraWorld)).toBe(true);
    expect(buffer.words).toHaveLength(0);
  });

  it('maps a view space point to the box: x and z from 0 to 1, y from -1 to 1 (texture_storage.cpp:3367)', () => {
    const floats = floatsOf(packed([decal(new THREE.Vector3(0, 0, -8))]));

    const toBox = new THREE.Matrix4().fromArray(floats, 0);
    expect(new THREE.Vector3(-1, -2, -9).applyMatrix4(toBox).toArray()).toEqual([0, -1, 0]);
    expect(new THREE.Vector3(1, 2, -7).applyMatrix4(toBox).toArray()).toEqual([1, 1, 1]);
  });

  it('lays the rects, the linear modulate, the energy, the mask and the fades out in order', () => {
    const buffer = packed([decal(new THREE.Vector3(0, 0, -8), { modulate: { r: 0.5, g: 1, b: 0, a: 0.5 } })]);
    const floats = floatsOf(buffer);

    expect(buffer.words).toHaveLength(DECAL_DATA_WORDS);
    expect(floats[19]).toBe(0.75);
    expect([...floats.slice(20, 24)]).toEqual([0.25, 0.5, 0.125, 0.0625]);
    expect([...floats.slice(24, 36)]).toEqual(new Array(12).fill(0));
    expect(floats[36]).toBeCloseTo(0.214, 3);
    expect([...floats.slice(37, 40)]).toEqual([1, 0, 0.5]);
    expect(floats[40]).toBe(2);
    expect(buffer.words[41]).toBe(0xfffff);
    expect([...floats.slice(42, 44)].map((value) => Math.fround(value))).toEqual([
      Math.fround(0.3),
      Math.fround(0.4),
    ]);
  });

  it('holds the up axis in view space with the normal fade', () => {
    const camera = new THREE.Matrix4().makeRotationX(Math.PI / 2);
    const floats = floatsOf(packed([decal(new THREE.Vector3(0, 0, -8))], camera));

    const up = new THREE.Vector3().fromArray(floats, 56);
    expect(up.distanceTo(new THREE.Vector3(0, 0, -1))).toBeLessThan(1e-6);
    expect(floats[59]).toBe(0.25);
  });

  it('holds the orthonormal basis in view space only for a decal with a normal map', () => {
    const scaled = decal(new THREE.Vector3(0, 0, -8), {}, ['albedo', 'normal']);
    scaled.matrixWorld.scale(new THREE.Vector3(3, 1, 1));
    const withNormal = floatsOf(packed([scaled]));
    const without = floatsOf(packed([decal(new THREE.Vector3(0, 0, -8))]));

    expect([...withNormal.slice(44, 56)]).toEqual([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0]);
    expect([...without.slice(44, 56)]).toEqual(new Array(12).fill(0));
  });

  it('lays the decals out nearest first, less their sorting offset', () => {
    const near = decal(new THREE.Vector3(0, 0, -4), { albedo_mix: 0.25 });
    const far = decal(new THREE.Vector3(0, 0, -8), { albedo_mix: 0.5 });
    const offset = decal(new THREE.Vector3(0, 0, -12), { albedo_mix: 1, sorting_offset: 10 });
    const floats = floatsOf(packed([far, near, offset]));

    expect([floats[19], floats[DECAL_DATA_WORDS + 19], floats[2 * DECAL_DATA_WORDS + 19]]).toEqual([
      1, 0.25, 0.5,
    ]);
  });

  it("leaves out a decal past its distance fade, and fades one inside it by Godot's smoothstep", () => {
    const fading = { distance_fade_enabled: true, distance_fade_begin: 5, distance_fade_length: 4 };
    const buffer = packed([
      decal(new THREE.Vector3(0, 0, -10), fading),
      decal(new THREE.Vector3(0, 0, -7), fading),
    ]);
    const floats = floatsOf(buffer);

    expect(buffer.words).toHaveLength(DECAL_DATA_WORDS);
    expect(floats[39]).toBe(0.25);
    expect(floats[40]).toBe(1);
  });

  it('keeps the place of a decal with neither albedo nor emission, and gives the next its cluster index', () => {
    const empty = decal(new THREE.Vector3(0, 0, -4), {}, ['normal']);
    const drawn = decal(new THREE.Vector3(0, 0, -8));
    const buffer = packed([empty, drawn]);

    expect(buffer.words).toHaveLength(2 * DECAL_DATA_WORDS);
    expect(buffer.boxes).toHaveLength(1);
    expect(buffer.boxes[0]!.transform).toBe(drawn.matrixWorld);
    expect(buffer.boxes[0]!.halfSize.toArray()).toEqual([1, 2, 1]);
  });

  it('uses the nearer projection when a decal with only a normal map takes the first row', () => {
    const far = new THREE.Vector3(0, 0, -8);
    const drawn = decal(far, { albedo_mix: 0.5 }, ['albedo', 'emission']);
    const last = decal(new THREE.Vector3(0, 0, -12), {}, ['emission']);
    const buffer = packed([drawn, last]);
    const maps = buffer.words.slice(16, 56);
    const near = new THREE.Vector3(0, 0, -4);
    const skipped = decal(near, { normal_fade: 0.75 }, ['normal']);
    skipped.matrixWorld.makeScale(1, -1, 1).setPosition(near);

    expect(buffer.pack([drawn, skipped], cameraWorld)).toBe(true);
    expect(buffer.boxes).toHaveLength(1);
    expect(buffer.boxes[0]!.transform).toBe(drawn.matrixWorld);
    const row = floatsOf(buffer);
    const toBox = new THREE.Matrix4().fromArray(row);
    expect(near.clone().applyMatrix4(toBox).toArray()).toEqual([0.5, 0, 0.5]);
    expect(far.clone().applyMatrix4(toBox).z).toBeLessThan(0);
    expect([...row.slice(56, 60)]).toEqual([0, -1, 0, 0.75]);
    expect(buffer.words.slice(16, 56)).toEqual(maps);
    expect(buffer.pack([drawn, skipped], cameraWorld)).toBe(false);
  });

  it('detects a change to the projection alone when the decal still has no maps', () => {
    const skipped = decal(new THREE.Vector3(0, 0, -4), {}, []);
    const buffer = packed([skipped]);
    skipped.matrixWorld.makeTranslation(0, 0, -5);
    expect(buffer.pack([skipped], cameraWorld)).toBe(true);
    expect(buffer.pack([skipped], cameraWorld)).toBe(false);
    expect(buffer.boxes).toHaveLength(0);
  });

  it('answers whether a pack changed the words', () => {
    const buffer = new DecalBuffer();
    const decals = [decal(new THREE.Vector3(0, 0, -8))];

    expect(buffer.pack(decals, cameraWorld)).toBe(true);
    expect(buffer.pack(decals, cameraWorld)).toBe(false);
    decals[0]!.matrixWorld.makeTranslation(0, 1, -8);
    expect(buffer.pack(decals, cameraWorld)).toBe(true);
  });

  it('reports a change when a decal loses its last albedo map but its words stay the same', () => {
    const buffer = new DecalBuffer();
    const at = new THREE.Vector3(0, 0, -8);
    buffer.pack([decal(at)], cameraWorld);
    const before = buffer.words.slice();

    expect(buffer.pack([decal(at, {}, ['normal'])], cameraWorld)).toBe(true);
    expect(buffer.words).toEqual(before);
    expect(buffer.boxes).toHaveLength(0);
  });
});
