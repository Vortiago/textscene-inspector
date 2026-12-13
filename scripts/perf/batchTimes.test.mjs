import { describe, expect, it } from 'vitest';
import { batchTimes } from './batchTimes.mjs';

describe('batchTimes', () => {
  it('keeps a stall above the 90th percentile in the total and the original sample order', () => {
    const ms = [3, 2, 1000, 1, 7, 9, 5, 4, 8, 6];
    const measured = batchTimes(ms);
    expect(measured).toMatchObject({ medianMs: 5, p90Ms: 9, maxMs: 1000, totalMs: 1045 });
    expect(measured.ms).toEqual([3, 2, 1000, 1, 7, 9, 5, 4, 8, 6]);
  });

  it('reports a single zero time in every statistic', () => {
    expect(batchTimes([0])).toEqual({ medianMs: 0, p90Ms: 0, maxMs: 0, totalMs: 0, ms: [0] });
  });

  it('refuses a run without measured batches', () => {
    expect(() => batchTimes([])).toThrow('at least one timed batch');
  });
});
