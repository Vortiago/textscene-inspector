import { describe, expect, it } from 'vitest';
import { compareReports } from './compare.mjs';

function run(calls, duration = 0) {
  const sizes = calls.map(([bytes]) => bytes);
  return {
    fixture: 'image.tscn',
    browser: '159',
    device: { renderer: 'Intel', subpixelBits: 8 },
    viewport: { width: 800, height: 500 },
    canvas: { width: 640, height: 400 },
    sha256: 'a'.repeat(64),
    knownBytes: sizes.reduce((sum, b) => sum + b, 0),
    largestBytes: Math.max(0, ...sizes),
    unknownCalls: 0,
    uploads: calls.map(([bytes, ms], i) => ({ bytes, ms, atMs: i * 100, method: 'texSubImage2D' })),
    textureWork: { longTasks: duration ? [{ startTime: 100, duration }] : [] },
  };
}

describe('texture upload comparison', () => {
  it('separates transfer sizes and call durations from page long tasks', () => {
    const whole = run([[12, 64]], 80);
    const bands = run([
      [4, 2],
      [4, 1],
      [4, 3],
    ]);
    const result = compareReports([whole, bands, whole, bands]);
    const metrics = Object.fromEntries(result.results.map((r) => [r.metric, [r.before, r.after]]));
    expect(metrics).toEqual({
      calls: [1, 3],
      knownBytes: [12, 12],
      largestBytes: [12, 4],
      callTimeMs: [64, 6],
      longestCallMs: [64, 3],
      longTasks: [1, 0],
      longTaskTimeMs: [80, 0],
      longestTaskMs: [80, 0],
    });
    expect(result.sha256).toBe(whole.sha256);
    expect(result.pairs).toBe(2);
  });

  it.each(['fixture', 'browser', 'device', 'canvas', 'viewport', 'sha256'])('rejects changed %s', (field) => {
    const before = run([[4, 2]]);
    const next = {
      ...before,
      [field]: {
        fixture: 'b',
        browser: '160',
        device: { renderer: 'other' },
        canvas: { width: 320, height: 240 },
        viewport: { width: 720, height: 300 },
        sha256: 'b'.repeat(64),
      }[field],
    };
    expect(() => compareReports([before, next])).toThrow(/different|differs/);
  });

  it.each([
    { uploads: undefined },
    { largestBytes: 5 },
    { knownBytes: 1 },
    { uploads: [{ ms: -1, bytes: 4, atMs: 0 }] },
    { unknownCalls: 1 },
    { uploads: [{ bytes: null, ms: 1, atMs: 0 }], knownBytes: 0, largestBytes: 0, unknownCalls: 1 },
    { textureWork: undefined },
    { textureWork: { longTasks: [{ duration: NaN, startTime: 1 }] } },
  ])('rejects incomplete or contradictory samples %o', (changed) => {
    const before = run([[4, 2]]);
    expect(() => compareReports([before, { ...before, ...changed }])).toThrow(
      /Invalid texture upload report 2/
    );
  });
});
