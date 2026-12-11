import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { GradientColorSpace, GradientInterpolationMode } from '../../../godot/scene/gradientTexture';
import type { Gradient } from '../gradienttexture2d/types';
import { sourceColorSpace } from '../sourceColorSpace.testkit';
import { rasterizeGradientTexture1D } from './build';

const BLACK_TO_WHITE: Gradient = {
  interpolationMode: GradientInterpolationMode.LINEAR,
  interpolationColorSpace: GradientColorSpace.SRGB,
  stops: [
    { offset: 0, color: { r: 0, g: 0, b: 0, a: 1 } },
    { offset: 1, color: { r: 1, g: 1, b: 1, a: 1 } },
  ],
};

const OVERBRIGHT: Gradient = {
  ...BLACK_TO_WHITE,
  interpolationMode: GradientInterpolationMode.CONSTANT,
  stops: [{ offset: 0, color: { r: 2, g: 0.5, b: 0, a: 1 } }],
};

describe('rasterizeGradientTexture1D', () => {
  it('samples the gradient at i / (width - 1), so the last texel is its end (gradient_texture.cpp:123)', () => {
    const texture = rasterizeGradientTexture1D({ width: 3, useHdr: false }, BLACK_TO_WHITE);

    expect(Array.from(texture.image.data as Uint8Array)).toEqual([
      0, 0, 0, 255, 128, 128, 128, 255, 255, 255, 255, 255,
    ]);
  });

  it('is one row of width texels', () => {
    const texture = rasterizeGradientTexture1D({ width: 256, useHdr: false }, BLACK_TO_WHITE);

    expect([texture.image.width, texture.image.height]).toEqual([256, 1]);
  });

  it('keeps a channel past 1 with use_hdr', () => {
    const texture = rasterizeGradientTexture1D({ width: 2, useHdr: true }, OVERBRIGHT);

    expect(THREE.DataUtils.fromHalfFloat((texture.image.data as Uint16Array)[0]!)).toBe(2);
  });

  it('gives RGBA8 an sRGB view and the use_hdr floats none', () => {
    const spaces = [false, true].map((useHdr) =>
      sourceColorSpace(rasterizeGradientTexture1D({ width: 2, useHdr }, BLACK_TO_WHITE))
    );

    expect(spaces).toEqual([THREE.SRGBColorSpace, THREE.NoColorSpace]);
  });
});
