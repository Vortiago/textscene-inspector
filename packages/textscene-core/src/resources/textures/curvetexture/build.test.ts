import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { curveOf, point } from '../../curves/curve/curve.testkit';
import { sourceColorSpace } from '../sourceColorSpace.testkit';
import { rasterizeCurveTexture, rasterizeCurveXYZTexture } from './build';
import { CurveTextureMode } from '../../../godot/scene/curveTexture';

/** A straight curve from 0 to 1, whose baked samples are exact. */
const RISING = curveOf(point(0, 0, 0, 1), point(1, 1, 1, 0));
const FALLING = curveOf(point(0, 1, 0, -1), point(1, 0, -1, 0));

const texelsOf = (texture: THREE.DataTexture) =>
  Array.from(texture.image.data as Uint16Array, (half) => THREE.DataUtils.fromHalfFloat(half));

const texelAt = (texture: THREE.DataTexture, x: number) => texelsOf(texture).slice(x * 4, x * 4 + 4);

describe('rasterizeCurveTexture', () => {
  it('samples the curve at i / width (curve_texture.cpp:104)', () => {
    const texture = rasterizeCurveTexture({ width: 32, mode: CurveTextureMode.RED }, RISING);

    expect(texelAt(texture, 8)).toEqual([0.25, 0, 0, 1]);
  });

  it('repeats the sample in red, green and blue in RGB mode', () => {
    const texture = rasterizeCurveTexture({ width: 32, mode: CurveTextureMode.RGB }, RISING);

    expect(texelAt(texture, 16)).toEqual([0.5, 0.5, 0.5, 1]);
  });

  it('holds zero without a curve', () => {
    const texture = rasterizeCurveTexture({ width: 32, mode: CurveTextureMode.RGB }, null);

    expect(texelAt(texture, 16)).toEqual([0, 0, 0, 1]);
  });

  it('is one row of width texels', () => {
    const texture = rasterizeCurveTexture({ width: 64, mode: CurveTextureMode.RED }, RISING);

    expect([texture.image.width, texture.image.height]).toEqual([64, 1]);
  });

  it('gives the float formats of both modes no sRGB view', () => {
    const spaces = [CurveTextureMode.RGB, CurveTextureMode.RED].map((mode) =>
      sourceColorSpace(rasterizeCurveTexture({ width: 32, mode }, RISING))
    );

    expect(spaces).toEqual([THREE.NoColorSpace, THREE.NoColorSpace]);
  });
});

describe('rasterizeCurveXYZTexture', () => {
  it('samples each curve into its own channel', () => {
    const texture = rasterizeCurveXYZTexture(32, [RISING, FALLING, RISING]);

    expect(texelAt(texture, 8)).toEqual([0.25, 0.75, 0.25, 1]);
  });

  it('holds zero in the channel of a missing curve', () => {
    const texture = rasterizeCurveXYZTexture(32, [RISING, null, FALLING]);

    expect(texelAt(texture, 16)).toEqual([0.5, 0, 0.5, 1]);
  });
});
