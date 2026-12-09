import { describe, expect, it } from 'vitest';
import { SSAO_QUALITY, type SsaoQuality } from './screenSpaceAmbientOcclusion';
import {
  SSIL_ENVIRONMENT_DEFAULTS,
  SSIL_PROJECT_DEFAULTS,
  ssilGatherParameters,
} from './screenSpaceIndirectLighting';

const NEAR = 0.05;
const FAR = 4000;

/** A perspective projection, column-major, with `1 / tan` of each half field of view on its diagonal. */
const perspective = (xScale: number, yScale: number): number[] => [
  ...[xScale, 0, 0, 0],
  ...[0, yScale, 0, 0],
  ...[0, 0, -(FAR + NEAR) / (FAR - NEAR), -1],
  ...[0, 0, (-2 * FAR * NEAR) / (FAR - NEAR), 0],
];

const gather = (quality: SsaoQuality = SSAO_QUALITY.MEDIUM) =>
  ssilGatherParameters(
    SSIL_ENVIRONMENT_DEFAULTS,
    { ...SSIL_PROJECT_DEFAULTS, quality },
    { width: 800, height: 600 },
    perspective(2, 1.5)
  );

describe('ssilGatherParameters', () => {
  it('scales the intensity by pi, as the gather sums radiance', () => {
    expect(gather().intensity).toBeCloseTo(Math.PI);
  });

  it('reads the planes from the projection, as Projection::get_z_near and get_z_far do', () => {
    const { z_near, z_far } = gather();
    expect([z_near, z_far].map((plane) => Math.round(plane * 1000) / 1000)).toEqual([NEAR, FAR]);
  });

  it('reaches 0.8 of the radius at Very Low, and limits it 1.5 times wider near the camera', () => {
    const veryLow = gather(SSAO_QUALITY.VERY_LOW);
    expect([veryLow.neg_inv_radius, veryLow.inv_radius_near_limit]).toEqual([
      -1 / (SSIL_ENVIRONMENT_DEFAULTS.radius * 0.8),
      1 / ((SSIL_ENVIRONMENT_DEFAULTS.radius * 1.2 * 1.5) / (1 / 1.5)),
    ]);
  });

  it('reads every fourth texel at half size', () => {
    expect(gather().half_screen_pixel_size).toEqual([4 / 800, 4 / 600]);
  });
});
