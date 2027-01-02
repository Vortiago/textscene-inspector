import { describe, expect, it } from 'vitest';
import {
  formatShadowPasses,
  formatShadowDraws,
  formatPositionalShadows,
  formatSceneWork,
  formatBytes,
  formatGpuShare,
} from './formatTimes.js';

describe('formatShadowDraws', () => {
  it.each([
    [0, 0, 0, 0, null],
    [3, 3, 0, 0, 'Shadow casters · 3 objects in 3 draws'],
    [12, 3, 2, 2048, 'Shadow casters · 12 objects in 3 draws, 2 uploads (2.0 KiB)'],
  ] as const)('reports %s shadow objects in %s draws', (objects, calls, uploads, bytes, expected) => {
    expect(
      formatShadowDraws({
        shadowObjectsPerFrame: objects,
        shadowDrawCallsPerFrame: calls,
        shadowRecordUploadsPerFrame: uploads,
        shadowRecordBytesPerFrame: bytes,
      })
    ).toBe(expected);
  });
});

describe('formatShadowPasses', () => {
  it.each([
    [0, 0, null],
    [1, 0, 'Shadow atlases · 1 depth only, 0 with colour'],
    [0, 1 / 60, 'Shadow atlases · 0 depth only, <0.05 with colour'],
  ] as const)('reports %s depth and %s colour passes', (depth, colour, text) => {
    expect(
      formatShadowPasses({ depthOnlyShadowPassesPerFrame: depth, colourShadowPassesPerFrame: colour })
    ).toBe(text);
  });
});

describe('formatSceneWork', () => {
  const idle = {
    spatialSceneReadsPerFrame: 0,
    spatialBlockPacksPerFrame: 0,
    worldTransformsPerFrame: 0,
    boundsUpdatesPerFrame: 0,
    boundsTestedPerFrame: 0,
    boundsInViewPerFrame: 0,
  };

  it('omits a view without 3D work', () => {
    expect(formatSceneWork(idle)).toBeNull();
  });

  it('reports scene reads for a shader with no camera tests', () => {
    expect(formatSceneWork({ ...idle, spatialSceneReadsPerFrame: 1 / 60 })).toContain(
      '<0.05 shader scene reads'
    );
  });

  it('reports transforms even in a frame without a camera test', () => {
    expect(formatSceneWork({ ...idle, worldTransformsPerFrame: 2 })).toContain('2 transforms');
  });

  it('keeps a single update distinguishable from zero', () => {
    expect(
      formatSceneWork({
        ...idle,
        boundsTestedPerFrame: 3,
        boundsInViewPerFrame: 2,
        boundsUpdatesPerFrame: 1 / 60,
      })
    ).toBe('3D · 0 transforms, <0.05 bounds updated, 2/3 in frustum');
  });
});

describe('formatGpuShare', () => {
  it.each([
    [0, '0%'],
    [0.486, '49%'],
    [1, '100%'],
    [1.25, '125%'],
  ])('formats a measured share of %s without capping late results', (share, expected) =>
    expect(formatGpuShare(share)).toBe(expected)
  );
});

describe('formatBytes', () => {
  it('can display a per-frame average under one byte', () => {
    expect(formatBytes(0.25)).toBe('0.3 B');
    expect(formatBytes(0)).toBe('0 B');
  });

  it('uses binary units at their boundaries', () => {
    expect(formatBytes(1024)).toBe('1.0 KiB');
    expect(formatBytes(1024 * 1024)).toBe('1.0 MiB');
  });

  it('distinguishes missing storage estimates from zero', () => {
    expect(formatBytes(null)).toBe('unknown');
  });
});

describe('formatPositionalShadows', () => {
  it('distinguishes scenes without positional maps from views reusing all their shadows', () => {
    const idle = {
      positionalShadowUpdatesPerFrame: 0,
      positionalShadowReusesPerFrame: 0,
      tightShadowUpdatesPerFrame: 0,
    };
    expect(formatPositionalShadows(idle)).toBeNull();
    expect(formatPositionalShadows({ ...idle, positionalShadowReusesPerFrame: 8 })).toBe(
      'Positional shadows · 0 updated, 8 reused'
    );
  });
});
