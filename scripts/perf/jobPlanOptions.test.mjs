import { describe, expect, it } from 'vitest';
import { jobPlanOptions } from './jobPlanOptions.mjs';

describe('job workload generator', () => {
  it('keeps the single and four field controls at 1024 by default', () => {
    for (const fields of [1, 4])
      expect(jobPlanOptions(['sample', '--pool', String(fields)])).toMatchObject({
        destination: 'sample',
        fields,
        size: 1024,
        pool: true,
      });
  });

  it.each([2, 128, 384, 4096])('accepts a %i pixel field', (size) => {
    expect(jobPlanOptions(['one', '--pool', '1', '--size', String(size)]).size).toBe(size);
  });

  it.each([0, 1, 1.5, 4097])('rejects a %i pixel field before writing any files', (size) => {
    expect(() => jobPlanOptions(['one', '--pool', '1', '--size', String(size)])).toThrow('--size 2..4096');
  });

  it('keeps the atlas and volume controls separate from the pool generator', () => {
    expect(jobPlanOptions(['mixed', '--fields', '3'])).toMatchObject({ pool: false, fields: 3 });
    expect(jobPlanOptions(['fog', '--volume'])).toMatchObject({ pool: false, volume: true });
    expect(() => jobPlanOptions(['mixed', '--size', '128'])).toThrow('Usage');
    expect(() => jobPlanOptions(['fog', '--pool', '1', '--volume'])).toThrow('Usage');
  });

  it('generates one or two tile layers as a separate live edit plan', () => {
    for (const tiles of [1, 2]) expect(jobPlanOptions(['plan', '--tiles', String(tiles)]).tiles).toBe(tiles);
    for (const extra of [['--fields', '3'], ['--pool', '4'], ['--volume'], ['--size', '128']])
      expect(() => jobPlanOptions(['plan', '--tiles', '1', ...extra])).toThrow('Usage');
    for (const count of ['0', '1.5', '3'])
      expect(() => jobPlanOptions(['plan', '--tiles', count])).toThrow('--tiles 1..2');
  });
});
