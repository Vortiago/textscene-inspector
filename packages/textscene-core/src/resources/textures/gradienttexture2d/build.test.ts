import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { rasterizeGradientTexture2D } from './build';
import { decodeGradientTexture2D } from './decode';
import { gradientOf } from './gradient.testkit';
import { sourceColorSpace } from '../sourceColorSpace.testkit';

import type { Gradient, GradientTexture2D } from './types';
import {
  GradientTexture2DFill,
  GradientColorSpace,
  GradientInterpolationMode,
  GradientTexture2DRepeat,
} from '../../../godot/scene/gradientTexture';

// A radial white-to-transparent falloff, cubic-interpolated.
const coinGradient = (): Gradient =>
  gradientOf({
    interpolation_mode: '2',
    offsets: 'PackedFloat32Array(0, 0.642276, 1)',
    colors: 'PackedColorArray(1, 1, 1, 1, 1, 1, 1, 0.180392, 1, 1, 1, 0)',
  });

const coinTexture = (): GradientTexture2D =>
  decodeGradientTexture2D({
    fill: '1',
    fill_from: 'Vector2(0.5, 0.5)',
    fill_to: 'Vector2(0.5, 0.01)',
  });

describe('rasterizeGradientTexture2D', () => {
  it('produces an sRGB, linearly-filtered RGBA8 DataTexture of the right size', () => {
    const texture = rasterizeGradientTexture2D(coinTexture(), coinGradient());
    expect(texture).toBeInstanceOf(THREE.DataTexture);
    expect(texture.image.width).toBe(64);
    expect(texture.image.height).toBe(64);
    expect(texture.format).toBe(THREE.RGBAFormat);
    expect(texture.colorSpace).toBe(THREE.SRGBColorSpace);
    expect(texture.magFilter).toBe(THREE.LinearFilter);
    expect(texture.minFilter).toBe(THREE.LinearFilter);
  });

  it('keeps a use_hdr channel past 1 in a float texture', () => {
    const tex: GradientTexture2D = { ...decodeGradientTexture2D({ width: '1', height: '1' }), useHdr: true };
    const gradient: Gradient = {
      interpolationMode: GradientInterpolationMode.CONSTANT,
      interpolationColorSpace: GradientColorSpace.SRGB,
      stops: [{ offset: 0, color: { r: 2, g: 0.5, b: 0, a: 1 } }],
    };
    const texture = rasterizeGradientTexture2D(tex, gradient);
    expect(texture.type).toBe(THREE.HalfFloatType);
    expect(texture.colorSpace).toBe(THREE.NoColorSpace);
    expect(THREE.DataUtils.fromHalfFloat((texture.image.data as Uint16Array)[0]!)).toBe(2);
  });

  it('gives an RGBA8 texture an sRGB view (gradient_texture.cpp:239-270)', () => {
    const texture = rasterizeGradientTexture2D(coinTexture(), coinGradient());
    expect(sourceColorSpace(texture)).toBe(THREE.SRGBColorSpace);
  });

  it('gives a use_hdr texture none, as Godot stores it RGBAF', () => {
    const tex: GradientTexture2D = { ...coinTexture(), useHdr: true };
    expect(sourceColorSpace(rasterizeGradientTexture2D(tex, coinGradient()))).toBe(THREE.NoColorSpace);
  });

  it("puts Godot's TOP row at v = 1, matching a file-backed texture", () => {
    // WebGL's UNPACK_FLIP_Y does not apply to a typed-array DataTexture, so the
    // buffer carries the flip: v = 1 samples the last row, Godot's top row.
    const tex: GradientTexture2D = {
      width: 1,
      height: 4,
      fill: GradientTexture2DFill.LINEAR,
      fillFrom: { x: 0, y: 0 },
      fillTo: { x: 0, y: 1 },
      repeat: GradientTexture2DRepeat.NONE,
      useHdr: false,
    };
    // Black at Godot's top (offset 0), white at Godot's bottom (offset 1).
    const gradient: Gradient = {
      interpolationMode: GradientInterpolationMode.LINEAR,
      interpolationColorSpace: GradientColorSpace.SRGB,
      stops: [
        { offset: 0, color: { r: 0, g: 0, b: 0, a: 1 } },
        { offset: 1, color: { r: 1, g: 1, b: 1, a: 1 } },
      ],
    };
    const data = rasterizeGradientTexture2D(tex, gradient).image.data as Uint8Array;
    const row = (y: number) => data[y * 4]!;
    // Buffer row 0 is v = 0, which must be Godot's BOTTOM (white).
    expect(row(0)).toBeGreaterThan(row(3));
    // ...and the last buffer row is v = 1, Godot's top (black).
    expect(row(3)).toBeLessThan(64);
  });

  it('centre pixel ≈ first stop (opaque white), corner ≈ last stop (transparent)', () => {
    const texture = rasterizeGradientTexture2D(coinTexture(), coinGradient());
    const data = texture.image.data as Uint8Array;
    const at = (x: number, y: number) => {
      const i = (x + y * 64) * 4;
      return { r: data[i], g: data[i + 1], b: data[i + 2], a: data[i + 3] };
    };
    // Near the centre: opaque white glow core.
    const centre = at(32, 32);
    expect(centre.r).toBe(255);
    expect(centre.g).toBe(255);
    expect(centre.b).toBe(255);
    expect(centre.a).toBeGreaterThan(240);
    // Corner: fully faded. RGB stays white and alpha goes to 0.
    const corner = at(0, 0);
    expect(corner.r).toBe(255);
    expect(corner.a).toBe(0);
  });
});

describe('rasterizeGradientTexture2D in a colour space', () => {
  it('matches the RGBA8 row Godot 4.6.3 bakes for an OKLab red-to-blue gradient (gradient_texture.cpp:120-128)', () => {
    const gradient = gradientOf({
      interpolation_color_space: '2',
      colors: 'PackedColorArray(1, 0, 0, 1, 0, 0, 1, 1)',
    });
    const texture = rasterizeGradientTexture2D(
      decodeGradientTexture2D({ width: '5', height: '1' }),
      gradient
    );
    expect([...(texture.image.data as Uint8Array)]).toEqual([
      255, 0, 0, 255, 198, 73, 109, 255, 140, 83, 162, 255, 81, 71, 210, 255, 0, 0, 255, 255,
    ]);
  });
});
