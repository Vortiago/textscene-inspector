import { describe, expect, it } from 'vitest';
import { cameraGesture } from './cameraGestures.mjs';
import { compareReports } from './compare.mjs';

function allocation(frames, entries, options = {}) {
  const bytes = entries.reduce((sum, entry) => sum + entry[1], 0);
  return {
    fixture: 'example.tscn',
    browser: '159.0.8154.6',
    device: { renderer: 'Intel', subpixelBits: 8 },
    viewport: { width: 1280, height: 800 },
    canvas: { width: 631, height: 756 },
    sha256: 'a'.repeat(64),
    warmup: 30,
    requestedFrames: 60,
    samplingIntervalBytes: 2048,
    boundaryFrames: 2,
    frames,
    samples: entries.length,
    bytes,
    bytesPerFrame: bytes / frames,
    sites: entries.map(([source, bytes]) => ({ name: 'draw', source, bytes, bytesPerFrame: bytes / frames })),
    ...options,
  };
}

const before = allocation(60, [
  ['core/a.js:2', 3000],
  ['core/a.js:14', 1800],
  ['browser', 1200],
]);
const after = allocation(
  61,
  [
    ['core/a.js:20', 1830],
    ['bundle.js:10:47', 610],
  ],
  { boundaryFrames: 3 }
);

describe('compareReports on frame allocation samples', () => {
  it('keeps alternating freelook flights apart from recordings with both keys held', () => {
    const name = 'freelook-3d';
    const alternating = { name, target: 'canvas', step: 1, button: 2, moves: true, keys: ['KeyW', 'KeyS'] };
    const current = { name, ...cameraGesture(name) };
    expect(() =>
      compareReports([
        { ...before, gesture: alternating },
        { ...after, gesture: current },
      ])
    ).toThrow(/workload/);
  });

  it('keeps idle views, camera gestures and different step sizes apart', () => {
    const gesture = { name: 'orbit-3d', step: 1, button: 1 };
    const moving = { ...before, gesture };
    expect(compareReports([moving, { ...after, gesture }]).pairs).toBe(1);
    expect(() => compareReports([moving, after])).toThrow(/workload/);
    expect(() => compareReports([moving, { ...after, gesture: { ...gesture, step: 2 } }])).toThrow(
      /workload/
    );
  });

  it('compares bytes per actual frame, keeping protocol boundaries and grouping shifted lines by file', () => {
    const result = compareReports([before, after]);
    expect(result.pairs).toBe(1);
    expect(result.coverage).toEqual([
      { frames: 60, boundaryFrames: 2, samples: 3 },
      { frames: 61, boundaryFrames: 3, samples: 2 },
    ]);
    expect(result.results).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          label: 'example.tscn',
          metric: 'bytesPerFrame',
          before: 100,
          after: 40,
          percent: -60,
        }),
        expect.objectContaining({ label: 'Source core/a.js', series: [80, 30] }),
        expect.objectContaining({ label: 'Source browser', series: [20, 0] }),
        expect.objectContaining({ label: 'Source bundle.js', series: [0, 10], percent: null }),
      ])
    );
  });

  it('retains empty samples and takes the median across independent pairs (edge case)', () => {
    const empty = allocation(60, []);
    const result = compareReports([empty, after, before, empty, before, after]);
    expect(result.results[0]).toMatchObject({ before: 100, after: 40, series: [0, 40, 100, 0, 100, 40] });
  });

  it.each([
    ['browser', 'different'],
    ['device', { renderer: 'Other' }],
    ['canvas', { width: 10, height: 10 }],
    ['viewport', { width: 1280, height: 1024 }],
    ['fixture', 'another.tscn'],
    ['requestedFrames', 58],
    ['samplingIntervalBytes', 1024],
    ['warmup', 3],
  ])('rejects a different %s', (field, value) => {
    expect(() => compareReports([before, { ...after, [field]: value }])).toThrow(/environment or workload/);
  });

  it('rejects an opening frame that changed on any run', () => {
    const changed = { ...after, sha256: 'b'.repeat(64) };
    expect(() => compareReports([before, after, before, changed])).toThrow(
      'Report 4 differs for example.tscn'
    );
  });

  it.each([
    { bytes: -1 },
    { frames: 58 },
    { boundaryFrames: -1 },
    { sites: [] },
    { bytesPerFrame: 1 },
    { samples: NaN },
    { sha256: '' },
    { device: null },
    { sites: [{ source: 'browser', bytes: -1 }] },
  ])('rejects inconsistent or missing data %o', (patch) => {
    expect(() => compareReports([before, { ...after, ...patch }])).toThrow(/frame allocation/i);
  });

  it('rejects a mix of heap and CPU reports', () => {
    expect(() => compareReports([{ results: [] }, after])).toThrow(/frame allocation/i);
  });
});
