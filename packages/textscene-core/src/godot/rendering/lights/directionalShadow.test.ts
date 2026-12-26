import { describe, it, expect } from 'vitest';
import {
  DirectionalShadowMode,
  MAX_DIRECTIONAL_LIGHTS,
  blendsSplits,
  centredSplitExtent,
  directionalShadowFade,
  directionalLightsDrawn,
  directionalShadowLightRect,
  directionalShadowSlice,
  directionalShadowSnapStep,
  directionalShadowSplitAtlasRect,
  directionalShadowSplitCount,
  directionalShadowSplitDistances,
  directionalShadowSplitEnds,
  directionalShadowSplitRange,
  directionalShadowSplitTextureSize,
  directionalShadowTexelSize,
  pancakesCasters,
  sharesDirectionalShadowAtlas,
  texelPaddedRadius,
} from './directionalShadow.js';
import { DirectionalLightSkyMode } from './directionalLightSkyMode.js';

function emptyRange() {
  return { near: 0, far: 0 };
}

function emptyRect() {
  return { x: 0, y: 0, width: 0, height: 0 };
}

describe('destinations for a directional shadow fit', () => {
  it('writes each split distance and each repeated end through the supplied storage', () => {
    const distances = new Float64Array(5);
    const ends = new Float64Array(4);
    const range = emptyRange();
    expect(directionalShadowSlice(1, 101, 0, false, range)).toBe(range);
    expect(directionalShadowSplitDistances(range, 2, [0.25], distances)).toBe(distances);
    expect(directionalShadowSplitEnds(distances, 2, ends)).toBe(ends);
    expect([...ends]).toEqual([26, 101, 101, 101]);
    expect(directionalShadowSplitRange(distances, 1, false, range)).toBe(range);
    expect(range).toEqual({ near: 26, far: 101 });
  });

  it('rewrites the same rectangles when the light count and split count change', () => {
    const light = emptyRect();
    const split = { ...light };
    expect(directionalShadowLightRect(4096, 4, 3, light)).toBe(light);
    expect(directionalShadowSplitAtlasRect(4, 3, light, split)).toBe(split);
    expect(split).toEqual({ x: 3072, y: 3072, width: 1024, height: 1024 });
    directionalShadowLightRect(4096, 1, 0, light);
    directionalShadowSplitAtlasRect(1, 0, light, split);
    expect(split).toEqual({ x: 0, y: 0, width: 4096, height: 4096 });
  });

  it('writes a new fade over the same record after a non-finite start', () => {
    const fade = { from: 0, to: 0 };
    expect(directionalShadowFade(100, Number.NaN, fade)).toBe(fade);
    expect(fade.from).toBeCloseTo(99.9, 12);
    directionalShadowFade(50, 0.5, fade);
    expect(fade).toEqual({ from: 25, to: 50 });
  });
});

describe('centredSplitExtent', () => {
  it('keeps the full half-width of a centred projection', () => {
    expect(centredSplitExtent(2, 0)).toBe(1);
  });

  // Projection.get_fov() on these two frusta gives 45 degrees in Godot 4.6.3.
  it.each([1, -1])('recentres the clip range at offset %i', (offset) => {
    expect(centredSplitExtent(2, offset)).toBeCloseTo(0.8284271247461901, 12);
  });

  it('handles an optical axis outside the frustum (edge case)', () => {
    expect(centredSplitExtent(2, 1.25)).toBeCloseTo(0.7525761352708752, 6);
  });
});

describe('directionalShadowSlice', () => {
  it('pulls the far end in to the shadow max distance for a perspective camera', () => {
    expect(directionalShadowSlice(0.05, 4000, 80, false, emptyRange())).toEqual({ near: 0.05, far: 80 });
  });

  it('keeps the camera far plane when it is nearer than the shadow max distance', () => {
    expect(directionalShadowSlice(0.1, 50, 80, false, emptyRange())).toEqual({ near: 0.1, far: 50 });
  });

  it('ignores the shadow max distance for an orthogonal camera', () => {
    expect(directionalShadowSlice(0.05, 4000, 80, true, emptyRange())).toEqual({ near: 0.05, far: 4000 });
  });

  it('reads a zero shadow max distance as the camera far plane', () => {
    expect(directionalShadowSlice(0.05, 300, 0, false, emptyRange())).toEqual({ near: 0.05, far: 300 });
  });

  it('keeps the far end 0.001 past the near end (edge case)', () => {
    const slice = directionalShadowSlice(10, 20, 5, false, emptyRange());
    expect(slice.near).toBe(10);
    expect(slice.far).toBeCloseTo(10.001, 12);
  });

  it('passes a nan far plane through to the near floor (error case)', () => {
    // MIN and MAX answer their second operand when a comparison with nan fails.
    const slice = directionalShadowSlice(1, Number.NaN, 0, false, emptyRange());
    expect(slice.far).toBeCloseTo(1.001, 12);
    expect(slice.near).toBe(1);
  });
});

describe('texelPaddedRadius', () => {
  it('adds one texel on each side of the map', () => {
    expect(texelPaddedRadius(1023, 2048)).toBeCloseTo(1024, 9);
  });

  it('leaves a zero radius at zero (edge case)', () => {
    expect(texelPaddedRadius(0, 2048)).toBe(0);
  });

  it('answers infinity for a two-texel map (error case)', () => {
    expect(texelPaddedRadius(1, 2)).toBe(Infinity);
  });
});

describe('directionalShadowSnapStep', () => {
  it('is four radii over the map size', () => {
    expect(directionalShadowSnapStep(512, 2048)).toBe(1);
  });

  it('is zero for a zero radius, which snapped() reads as no snapping (edge case)', () => {
    expect(directionalShadowSnapStep(0, 2048)).toBe(0);
  });

  it('answers infinity for an empty map (error case)', () => {
    expect(directionalShadowSnapStep(1, 0)).toBe(Infinity);
  });
});

describe('directionalShadowTexelSize', () => {
  it('is the map diameter over its size', () => {
    expect(directionalShadowTexelSize(1024, 4096)).toBe(0.5);
  });

  it('is zero for a zero radius (edge case)', () => {
    expect(directionalShadowTexelSize(0, 4096)).toBe(0);
  });

  it('answers infinity for an empty map (error case)', () => {
    expect(directionalShadowTexelSize(1, 0)).toBe(Infinity);
  });
});

describe('pancakesCasters', () => {
  it('pancakes for a positive pancake size', () => {
    expect(pancakesCasters(20)).toBe(true);
  });

  it('does not pancake at zero (edge case)', () => {
    expect(pancakesCasters(0)).toBe(false);
  });

  it('does not pancake for nan (error case)', () => {
    expect(pancakesCasters(Number.NaN)).toBe(false);
  });
});

describe('directionalShadowSplitCount', () => {
  it('draws one, two or four splits for the three modes', () => {
    expect(directionalShadowSplitCount(DirectionalShadowMode.ORTHOGONAL)).toBe(1);
    expect(directionalShadowSplitCount(DirectionalShadowMode.PARALLEL_2_SPLITS)).toBe(2);
    expect(directionalShadowSplitCount(DirectionalShadowMode.PARALLEL_4_SPLITS)).toBe(4);
  });

  it('draws no split for a mode past the enum (edge case)', () => {
    expect(directionalShadowSplitCount(3)).toBe(0);
  });

  it('draws no split for nan (error case)', () => {
    expect(directionalShadowSplitCount(Number.NaN)).toBe(0);
  });
});

describe('directionalShadowSplitDistances', () => {
  const slice = { near: 0.05, far: 100.05 };
  const offsets = [0.1, 0.2, 0.5];

  it('places the four splits at their fractions of the slice', () => {
    const distances = directionalShadowSplitDistances(slice, 4, offsets, []);
    expect(distances).toHaveLength(5);
    [0.05, 10.05, 20.05, 50.05, 100.05].forEach((depth, i) => expect(distances[i]).toBeCloseTo(depth, 9));
  });

  it('ends two splits at the slice far end, never at split_2 (edge case)', () => {
    const distances = directionalShadowSplitDistances(slice, 2, offsets, []);
    expect(distances).toHaveLength(3);
    expect(distances[1]).toBeCloseTo(10.05, 9);
    expect(distances[2]).toBe(100.05);
  });

  it('places a missing offset at the slice near end (error case)', () => {
    const distances = directionalShadowSplitDistances(slice, 4, [0.1], []);
    expect(distances[2]).toBe(0.05);
  });
});

describe('directionalShadowSplitRange', () => {
  const distances = [0, 10, 20, 50, 100];

  it('covers its own depths without blending', () => {
    expect(directionalShadowSplitRange(distances, 2, false, emptyRange())).toEqual({ near: 20, far: 50 });
  });

  it('starts where the previous split starts with blending', () => {
    expect(directionalShadowSplitRange(distances, 2, true, emptyRange())).toEqual({ near: 10, far: 50 });
  });

  it('keeps the first split at the slice near end with blending (edge case)', () => {
    expect(directionalShadowSplitRange(distances, 0, true, emptyRange())).toEqual({ near: 0, far: 10 });
  });

  it('answers an undefined far end for a split past the last (error case)', () => {
    expect(directionalShadowSplitRange(distances, 4, false, emptyRange()).far).toBeUndefined();
  });
});

describe('directionalShadowSplitEnds', () => {
  it('gives each of four splits its own far end', () => {
    expect(directionalShadowSplitEnds([0, 10, 20, 50, 100], 4, [])).toEqual([10, 20, 50, 100]);
  });

  it('repeats the last far end for two splits (edge case)', () => {
    expect(directionalShadowSplitEnds([0, 10, 100], 2, [])).toEqual([10, 100, 100, 100]);
  });

  it('repeats the one far end for an orthogonal light (edge case)', () => {
    expect(directionalShadowSplitEnds([0, 100], 1, [])).toEqual([100, 100, 100, 100]);
  });

  it('answers undefined ends for distances shorter than the split count (error case)', () => {
    expect(directionalShadowSplitEnds([0], 2, [])).toEqual([undefined, undefined, undefined, undefined]);
  });
});

describe('blendsSplits', () => {
  it('blends a split light that asks for it', () => {
    expect(blendsSplits(4, true)).toBe(true);
  });

  it('never blends an orthogonal light (edge case)', () => {
    expect(blendsSplits(1, true)).toBe(false);
  });

  it('does not blend a split light that does not ask (error case)', () => {
    expect(blendsSplits(2, false)).toBe(false);
  });
});

describe('sharesDirectionalShadowAtlas', () => {
  it('shares the atlas for a shadowed light that lights the scene and the sky', () => {
    expect(sharesDirectionalShadowAtlas(true, DirectionalLightSkyMode.LIGHT_AND_SKY)).toBe(true);
    expect(sharesDirectionalShadowAtlas(true, DirectionalLightSkyMode.LIGHT_ONLY)).toBe(true);
  });

  it('leaves out a light that lights only the sky (edge case)', () => {
    expect(sharesDirectionalShadowAtlas(true, DirectionalLightSkyMode.SKY_ONLY)).toBe(false);
  });

  it('leaves out a light whose shadow is off', () => {
    expect(sharesDirectionalShadowAtlas(false, DirectionalLightSkyMode.LIGHT_AND_SKY)).toBe(false);
  });

  it('shares the atlas for an unknown sky mode, as only Sky Only is left out (error case)', () => {
    expect(sharesDirectionalShadowAtlas(true, 7)).toBe(true);
  });
});

describe('directionalLightsDrawn', () => {
  it('draws every light up to the eighth, in order', () => {
    expect(directionalLightsDrawn(['a', 'b', 'c'], [])).toEqual(['a', 'b', 'c']);
  });

  it('stops at the eighth light (edge case)', () => {
    const lights = Array.from({ length: MAX_DIRECTIONAL_LIGHTS + 1 }, (_, index) => index);
    expect(directionalLightsDrawn(lights, [])).toEqual(lights.slice(0, MAX_DIRECTIONAL_LIGHTS));
  });

  it('draws no light for a scene without one (error case)', () => {
    expect(directionalLightsDrawn([], ['old'])).toEqual([]);
  });
});

describe('directionalShadowLightRect', () => {
  it('gives one light the whole atlas', () => {
    expect(directionalShadowLightRect(4096, 1, 0, emptyRect())).toEqual({
      x: 0,
      y: 0,
      width: 4096,
      height: 4096,
    });
  });

  it('gives two lights the halves of the width at full height', () => {
    expect(directionalShadowLightRect(4096, 2, 0, emptyRect())).toEqual({
      x: 0,
      y: 0,
      width: 2048,
      height: 4096,
    });
    expect(directionalShadowLightRect(4096, 2, 1, emptyRect())).toEqual({
      x: 2048,
      y: 0,
      width: 2048,
      height: 4096,
    });
  });

  it('gives three lights quadrants in reading order (edge case)', () => {
    expect(directionalShadowLightRect(4096, 3, 2, emptyRect())).toEqual({
      x: 0,
      y: 2048,
      width: 2048,
      height: 2048,
    });
  });

  it('doubles the columns again past four lights', () => {
    expect(directionalShadowLightRect(4096, 5, 4, emptyRect())).toEqual({
      x: 0,
      y: 2048,
      width: 1024,
      height: 2048,
    });
    expect(directionalShadowLightRect(4096, 8, 7, emptyRect())).toEqual({
      x: 3072,
      y: 2048,
      width: 1024,
      height: 2048,
    });
  });

  it('truncates an odd share to whole texels, as Rect2i does (edge case)', () => {
    expect(directionalShadowLightRect(4095, 2, 1, emptyRect())).toEqual({
      x: 2047,
      y: 0,
      width: 2047,
      height: 4095,
    });
  });

  it('gives a count of zero the whole atlas (error case)', () => {
    expect(directionalShadowLightRect(4096, 0, 0, emptyRect())).toEqual({
      x: 0,
      y: 0,
      width: 4096,
      height: 4096,
    });
  });
});

describe('directionalShadowSplitTextureSize', () => {
  const ALONE = { width: 4096, height: 4096 };
  const HALF_WIDTH = { width: 2048, height: 4096 };

  it('halves the atlas for four splits', () => {
    expect(directionalShadowSplitTextureSize(4, ALONE)).toBe(2048);
  });

  it('keeps the atlas width for two splits (edge case)', () => {
    expect(directionalShadowSplitTextureSize(2, ALONE)).toBe(4096);
  });

  it('counts the larger side of a light that shares the atlas', () => {
    expect(directionalShadowSplitTextureSize(1, HALF_WIDTH)).toBe(4096);
    expect(directionalShadowSplitTextureSize(2, HALF_WIDTH)).toBe(2048);
    expect(directionalShadowSplitTextureSize(4, HALF_WIDTH)).toBe(2048);
  });

  it('keeps the whole rectangle for a count with no split (error case)', () => {
    expect(directionalShadowSplitTextureSize(0, HALF_WIDTH)).toBe(4096);
  });
});

describe('directionalShadowSplitAtlasRect', () => {
  const ALONE = { x: 0, y: 0, width: 4096, height: 4096 };
  const SECOND_OF_TWO = { x: 2048, y: 0, width: 2048, height: 4096 };

  it('puts four splits in the quadrants in reading order', () => {
    expect(directionalShadowSplitAtlasRect(4, 1, ALONE, emptyRect())).toEqual({
      x: 2048,
      y: 0,
      width: 2048,
      height: 2048,
    });
    expect(directionalShadowSplitAtlasRect(4, 2, ALONE, emptyRect())).toEqual({
      x: 0,
      y: 2048,
      width: 2048,
      height: 2048,
    });
    expect(directionalShadowSplitAtlasRect(4, 3, ALONE, emptyRect())).toEqual({
      x: 2048,
      y: 2048,
      width: 2048,
      height: 2048,
    });
  });

  it('puts two splits in the halves of the height (edge case)', () => {
    expect(directionalShadowSplitAtlasRect(2, 1, ALONE, emptyRect())).toEqual({
      x: 0,
      y: 2048,
      width: 4096,
      height: 2048,
    });
  });

  it('lays the splits out inside a light that shares the atlas', () => {
    expect(directionalShadowSplitAtlasRect(4, 3, SECOND_OF_TWO, emptyRect())).toEqual({
      x: 3072,
      y: 2048,
      width: 1024,
      height: 2048,
    });
    expect(directionalShadowSplitAtlasRect(2, 1, SECOND_OF_TWO, emptyRect())).toEqual({
      x: 2048,
      y: 2048,
      width: 2048,
      height: 2048,
    });
  });

  it('gives an orthogonal light its whole rectangle', () => {
    expect(directionalShadowSplitAtlasRect(1, 0, SECOND_OF_TWO, emptyRect())).toEqual(SECOND_OF_TWO);
  });

  it('gives an unknown count the whole rectangle (error case)', () => {
    expect(directionalShadowSplitAtlasRect(3, 2, ALONE, emptyRect())).toEqual(ALONE);
  });
});

describe('directionalShadowFade', () => {
  it('fades from the fade start of the slice to its far end', () => {
    const fade = directionalShadowFade(80, 0.8, { from: 0, to: 0 });
    expect(fade.from).toBeCloseTo(64, 12);
    expect(fade.to).toBe(80);
  });

  it('caps a fade start of 1 below the far end, so the fade stays defined (edge case)', () => {
    const fade = directionalShadowFade(100, 1, { from: 0, to: 0 });
    expect(fade.from).toBeCloseTo(99.9, 12);
    expect(fade.from).toBeLessThan(fade.to);
  });

  it('reads a nan fade start as the ceiling, as Godot MIN does (error case)', () => {
    expect(directionalShadowFade(100, Number.NaN, { from: 0, to: 0 }).from).toBeCloseTo(99.9, 12);
  });

  it('fades across the whole slice for a fade start of 0 (edge case)', () => {
    expect(directionalShadowFade(50, 0, { from: 0, to: 0 })).toEqual({ from: 0, to: 50 });
  });
});
