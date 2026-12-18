import { describe, expect, it } from 'vitest';
import {
  compareSurfaceKeys,
  depthLayer,
  MAX_REPEATS,
  repeatsPrevious,
  type RepeatedSurface,
  type SurfaceKey,
} from './surfaceRepeats';

const KEY: SurfaceKey = {
  geometryId: 4,
  surfaceIndex: 1,
  depthLayer: 3,
  usesLightmap: false,
  usesProjector: false,
  usesSoftShadow: false,
  lodIndex: 0,
};

const SURFACE: RepeatedSurface = { key: KEY, canRepeat: true, isMirrored: false };

const surfaceWith = (key: Partial<SurfaceKey>, rest: Partial<RepeatedSurface> = {}): RepeatedSurface => ({
  ...SURFACE,
  ...rest,
  key: { ...KEY, ...key },
});

describe('repeatsPrevious (render_forward_clustered.cpp:866-868)', () => {
  it.each<[string, RepeatedSurface, boolean]>([
    ['an equal surface', surfaceWith({}), true],
    ['another mesh', surfaceWith({ geometryId: 5 }), false],
    ['another surface of the mesh', surfaceWith({ surfaceIndex: 2 }), false],
    ['another depth layer', surfaceWith({ depthLayer: 4 }), false],
    ['a lightmapped surface', surfaceWith({ usesLightmap: true }), false],
    ['a surface a projector lights', surfaceWith({ usesProjector: true }), false],
    ['a surface a soft shadow lights', surfaceWith({ usesSoftShadow: true }), false],
    ['another LOD', surfaceWith({ lodIndex: 2 }), false],
    ['a mirrored instance', surfaceWith({}, { isMirrored: true }), false],
    ['a MultiMesh or a skinned mesh', surfaceWith({}, { canRepeat: false }), false],
  ])('%s: %s', (_name, surface, expected) => {
    expect(repeatsPrevious(SURFACE, surface, 1)).toBe(expected);
  });

  it('never repeats after a surface that cannot', () => {
    expect(repeatsPrevious({ ...SURFACE, canRepeat: false }, SURFACE, 1)).toBe(false);
  });

  it(`starts a new draw after ${MAX_REPEATS} repeats`, () => {
    expect(repeatsPrevious(SURFACE, SURFACE, MAX_REPEATS - 1)).toBe(true);
    expect(repeatsPrevious(SURFACE, SURFACE, MAX_REPEATS)).toBe(false);
  });
});

describe('compareSurfaceKeys (sort_key1, render_forward_clustered.h:505-519)', () => {
  // Each row's left key sorts first: the field it changes outranks every field below it.
  it.each<[string, Partial<SurfaceKey>, Partial<SurfaceKey>]>([
    ['geometry outranks the surface', { geometryId: 1, surfaceIndex: 9 }, { geometryId: 2, surfaceIndex: 0 }],
    [
      'the surface outranks the depth layer',
      { surfaceIndex: 0, depthLayer: 15 },
      { surfaceIndex: 1, depthLayer: 0 },
    ],
    ['the depth layer outranks the lightmap', { depthLayer: 0, usesLightmap: true }, { depthLayer: 1 }],
    ['the lightmap outranks the projector', { usesProjector: true }, { usesLightmap: true }],
    ['the projector outranks the soft shadow', { usesSoftShadow: true }, { usesProjector: true }],
    ['the soft shadow outranks the LOD', { lodIndex: 7 }, { usesSoftShadow: true, lodIndex: 0 }],
    ['the LOD comes last', { lodIndex: 1 }, { lodIndex: 2 }],
  ])('%s', (_name, first, second) => {
    const a = { ...KEY, ...first };
    const b = { ...KEY, ...second };
    expect(compareSurfaceKeys(a, b)).toBeLessThan(0);
    expect(compareSurfaceKeys(b, a)).toBeGreaterThan(0);
  });

  it('answers zero for equal keys', () => {
    expect(compareSurfaceKeys(KEY, { ...KEY })).toBe(0);
  });
});

describe('depthLayer (render_forward_clustered.cpp:957)', () => {
  it.each<[number, number, number]>([
    [0, 100, 0],
    [6.24, 100, 0],
    [6.25, 100, 1],
    [50, 100, 8],
    [99.99, 100, 15],
    [100, 100, 15],
    [1000, 100, 15],
    [-5, 100, 0],
  ])('depth %f of %f is layer %i', (depth, zMax, layer) => {
    expect(depthLayer(depth, zMax)).toBe(layer);
  });
});
