import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { ltcTables } from '../../godot/rendering/lights/ltc';
import { ltcTextures } from './ltcTextures';

describe('ltcTextures', () => {
  it("holds Godot's tables in the float pair", () => {
    const { lut1, lut2 } = ltcTables();
    const { float } = ltcTextures();
    expect([float.lut1.image.data, float.lut2.image.data]).toEqual([lut1, lut2]);
  });

  it('gives the half-float pair the same texels at half precision', () => {
    const { lut2 } = ltcTextures().half;
    expect(lut2.type).toBe(THREE.HalfFloatType);
    expect(THREE.DataUtils.fromHalfFloat((lut2.image.data as Uint16Array)[0]!)).toBe(ltcTables().lut2[0]);
  });

  it('samples linearly and clamped, with no mipmaps', () => {
    const texture = ltcTextures().float.lut1;
    expect([texture.magFilter, texture.minFilter, texture.wrapS, texture.wrapT]).toEqual([
      THREE.LinearFilter,
      THREE.LinearFilter,
      THREE.ClampToEdgeWrapping,
      THREE.ClampToEdgeWrapping,
    ]);
  });

  it('gives back the same textures on a second call', () => {
    expect(ltcTextures()).toBe(ltcTextures());
  });
});
