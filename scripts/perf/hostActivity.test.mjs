import { describe, expect, it } from 'vitest';
import { hostActivity } from './hostActivity.mjs';

const start = { processors: 8, available: 4, at: 200, busy: 1600, idle: 4800, pressureUs: 100 };
const end = { ...start, at: 300, busy: 1800, idle: 5400, pressureUs: 32100 };

describe('host CPU activity while the browser records a view', () => {
  it('uses all processor time for the busy share and elapsed wall time for waiting', () => {
    expect(hostActivity(start, end)).toEqual({
      processors: 8,
      available: 4,
      wallMs: 100,
      busyPercent: 25,
      pressurePercent: 32,
    });
  });

  it('keeps an idle reading and omits unavailable or reset pressure counters', () => {
    for (const pressureUs of [undefined, 0, 2345678]) {
      const result = hostActivity(start, { ...end, busy: start.busy, pressureUs });
      expect(result.busyPercent).toBe(0);
      expect(result).not.toHaveProperty('pressurePercent');
    }
  });

  it('omits an interval across a CPU change, counter reset or a clock with no tick', () => {
    for (const change of [
      { processors: 4 },
      { available: 2 },
      { busy: 0 },
      { idle: 0 },
      { at: start.at },
      { busy: start.busy, idle: start.idle },
    ])
      expect(hostActivity(start, { ...end, ...change })).toBeUndefined();
  });
});
