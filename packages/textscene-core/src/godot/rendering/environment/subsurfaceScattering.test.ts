import { describe, expect, it } from 'vitest';
import {
  SSS_PROJECT_DEFAULTS,
  SSS_QUALITIES,
  scattersInProject,
  sssDefines,
  sssParameters,
} from './subsurfaceScattering';

const NEAR = 0.05;
const FAR = 4000;

/** A perspective projection, column-major, with `1 / tan` of each half field of view on its diagonal. */
const perspective = (xScale: number, yScale: number): number[] => [
  ...[xScale, 0, 0, 0],
  ...[0, yScale, 0, 0],
  ...[0, 0, -(FAR + NEAR) / (FAR - NEAR), -1],
  ...[0, 0, (-2 * FAR * NEAR) / (FAR - NEAR), 0],
];

/** An orthogonal projection of a view `size` high and as wide. */
const orthogonal = (size: number): number[] => [
  ...[2 / size, 0, 0, 0],
  ...[0, 2 / size, 0, 0],
  ...[0, 0, -2 / (FAR - NEAR), 0],
  ...[0, 0, -(FAR + NEAR) / (FAR - NEAR), 1],
];

describe('sssParameters', () => {
  it('takes the unit size from the projection of the plane (1, 0, -1, 1), as ss_effects.cpp:1764 does', () => {
    const { unit_size } = sssParameters(
      SSS_PROJECT_DEFAULTS,
      { width: 800, height: 600 },
      perspective(2, 1.5)
    );
    expect(unit_size).toBeCloseTo(2);
  });

  it('reads the planes and the orthogonal flag from the projection', () => {
    const parameters = sssParameters(SSS_PROJECT_DEFAULTS, { width: 8, height: 8 }, orthogonal(4));
    expect(
      [parameters.camera_z_near, parameters.camera_z_far].map((z) => Math.round(z * 1000) / 1000)
    ).toEqual([NEAR, FAR]);
    expect(parameters.orthogonal).toBe(true);
  });

  it('carries the project scale and depth scale, and the screen size', () => {
    const { scale, depth_scale, screen_size } = sssParameters(
      { ...SSS_PROJECT_DEFAULTS, scale: 0.2, depthScale: 0.5 },
      { width: 640, height: 360 },
      perspective(2, 1.5)
    );
    expect([scale, depth_scale, screen_size]).toEqual([0.2, 0.5, [640, 360]]);
  });
});

describe('sssDefines', () => {
  it('names the kernel of each quality, Low the smallest (ss_effects.cpp:352-354)', () => {
    expect(
      SSS_QUALITIES.filter((quality) => scattersInProject({ ...SSS_PROJECT_DEFAULTS, quality })).map(
        sssDefines
      )
    ).toEqual(['\n#define USE_11_SAMPLES\n', '\n#define USE_17_SAMPLES\n', '\n#define USE_25_SAMPLES\n']);
  });
});
