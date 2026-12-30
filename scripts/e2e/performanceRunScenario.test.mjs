import { describe, expect, it } from 'vitest';
import {
  panelRecordWaitMs,
  RECORD_TIMEOUT_MS,
  recordingProblem,
  recordWaitMs,
} from './performanceRunScenario.mjs';

describe('recordWaitMs', () => {
  it('allows a steady software renderer enough time for all requested frames', () => {
    expect(recordWaitMs(30, 3516.5)).toBeGreaterThan(30 * 3516.5);
    expect(recordWaitMs(2, 3516.5)).toBe(RECORD_TIMEOUT_MS);
  });

  it('gives the driver its full ten seconds after a long window', () => {
    const frames = 120;
    const ms = 3516.5;
    const steady = recordWaitMs(frames, ms);
    const timed = recordWaitMs(frames, ms, { waitForGpu: true });
    expect(steady).toBeGreaterThan(frames * ms);
    expect(timed - steady).toBe(10_000);
    expect(recordWaitMs(frames, ms, { waitForGpu: true, draws: 'only' })).toBeGreaterThan(timed);
  });

  it('bounds the estimate per frame and keeps the timeout within the range of a Node timer', () => {
    expect(recordWaitMs(120)).toBe(RECORD_TIMEOUT_MS);
    expect(recordWaitMs(120, 90_000)).toBe(120 * 15_000);
    expect(recordWaitMs(Number.MAX_SAFE_INTEGER, 90_000, { waitForGpu: true })).toBe(2 ** 31 - 1);
  });
});

describe('panelRecordWaitMs', () => {
  it('keeps the ordinary limit when both windows fit comfortably', () => {
    expect(panelRecordWaitMs(62.6)).toBe(RECORD_TIMEOUT_MS);
  });

  it('allows both real 120-frame windows at two frames a second', () => {
    expect(panelRecordWaitMs(500)).toBeGreaterThan(2 * 120 * 500);
  });

  it('bounds an unresponsive page even with an extreme opening frame', () => {
    expect(panelRecordWaitMs(93_108)).toBe(360_000);
    for (const invalid of [NaN, Infinity, 0, -1]) expect(panelRecordWaitMs(invalid)).toBe(RECORD_TIMEOUT_MS);
  });
});

const title = 'Performance run: Intel UHD Graphics 630, 16.0 FPS';
const frames = '- 62.60 ms a frame over 120 frames, CPU 58.60 ms';
const draws =
  'A second recording of 120 frames timed each draw, clear and blit (120 GPU samples, 0 pending, 0 dropped).';

describe('recordingProblem', () => {
  it('accepts the two complete windows, with and without GPU timing', () => {
    expect(recordingProblem(title, [frames, draws].join('\n'))).toBeNull();
    const calls =
      'A second recording of 120 frames counted draws, clears and blits, as this browser offers no GPU timer.';
    expect(recordingProblem(title, [frames, calls].join('\n'))).toBeNull();
  });

  it('rejects a partial result even when the panel offers a Send link', () => {
    expect(recordingProblem(title + ', partial', [frames, draws].join('\n'))).toMatch(/stopped early/);
  });

  it.each([
    [frames.replace('120', '40'), draws],
    [frames, draws.replace('120', '90')],
    [frames, ''],
  ])('rejects a short or missing window (%s, %s)', (first, second) =>
    expect(recordingProblem(title, [first, second].join('\n'))).toMatch(/120 frames/)
  );
});
