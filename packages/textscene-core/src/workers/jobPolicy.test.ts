import { describe, expect, it } from 'vitest';
import { configureJobWorkers, jobPolicy, pageJobPolicy, type JobWidth } from './jobPolicy';

describe('job worker policy', () => {
  it.each([undefined, 0, -1, NaN, Infinity, 1.2, 1, 2, 3])(
    'uses serial execution for %s processors',
    (hint) => {
      for (const width of ['auto', 1, 2, 4] as const) expect(jobPolicy(width, hint).width).toBe(1);
    }
  );

  it('leaves headroom and caps both requested and automatic parallelism', () => {
    expect(jobPolicy('auto', 4).width).toBe(2);
    expect(jobPolicy(4, 5).width).toBe(3);
    expect(jobPolicy('auto', 128).width).toBe(4);
    expect(jobPolicy(2, 128).width).toBe(2);
    expect(jobPolicy(1, 128).width).toBe(1);
  });

  it.each([-1, 0, 1.5, 3, 8, '4', 'all', null])('refuses an invalid host width %s', (width) => {
    expect(() => configureJobWorkers(width as JobWidth)).toThrow(RangeError);
  });

  it('preserves one choice across later views and repeated configuration', () => {
    configureJobWorkers(2);
    expect(pageJobPolicy(true).requested).toBe(2);
    expect(() => configureJobWorkers(2)).not.toThrow();
    expect(() => configureJobWorkers(4)).toThrow(/before mounting/);
    expect(pageJobPolicy().requested).toBe(2);
  });
});
