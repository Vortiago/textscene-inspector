import { describe, expect, it } from 'vitest';
import { formatPositionalShadows, formatBytes, formatGpuShare } from './formatTimes.js';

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
