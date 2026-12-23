import { describe, expect, it } from 'vitest';
import { describeSortKey } from '../../testing/sortKey.testkit';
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

describeSortKey<SurfaceKey>('compareSurfaceKeys', compareSurfaceKeys, {
  geometryId: { godot: 'render_forward_clustered.h:516', first: 1, second: 2 },
  surfaceIndex: { godot: 'render_forward_clustered.h:515', first: 0, second: 1 },
  depthLayer: { godot: 'render_forward_clustered.h:514', first: 0, second: 1 },
  usesLightmap: { godot: 'render_forward_clustered.h:509', first: false, second: true },
  usesProjector: { godot: 'render_forward_clustered.h:507', first: false, second: true },
  usesSoftShadow: { godot: 'render_forward_clustered.h:506', first: false, second: true },
  lodIndex: { godot: 'render_forward_clustered.h:505', first: 0, second: 1 },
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
