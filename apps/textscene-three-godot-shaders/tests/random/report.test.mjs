import { describe, expect, it } from 'vitest';
import { comparisonReport } from './report.mjs';

const program = { name: 'example', source: 'float probe(float a) { return a; }' };
const entry = {
  source: program.source,
  inputs: [['80000000', '40000000']],
  results: [['80000000'], ['40000000']],
};
const entries = { example: entry };

describe('comparisonReport', () => {
  it('retains all original inputs and outputs after the first mismatch and reduction', () => {
    const run = { seed: 99, godot: '4.6.3', adapter: 'device', browser: 'test' };
    const verdict = { passed: false, detail: 'lane 0', mismatches: 2 };
    const actual = { bits: [0, 0x40000001] };
    const result = { program, actual, verdict, reduced: { source: 'smaller' } };
    const report = comparisonReport(run, entries, [result]);

    expect(report).toEqual({
      ...run,
      probes: { example: { ...entry, ...verdict, transpilation: ['00000000', '40000001'] } },
    });
  });

  it('keeps matching lanes and the original NaN bits', () => {
    const actual = { bits: [0xffc00001] };
    const expected = { example: { ...entry, results: [['7fc00000']] } };
    const verdict = { passed: true, mismatches: 0, detail: '' };
    const report = comparisonReport({}, expected, [{ program, actual, verdict }]);

    expect(report.probes.example).toMatchObject({
      passed: true,
      results: [['7fc00000']],
      transpilation: ['ffc00001'],
    });
  });

  it('preserves refusals and their errors', () => {
    const actual = { isRefusal: true, error: 'cannot translate' };
    const verdict = { passed: false, mismatches: 0, detail: actual.error };
    const report = comparisonReport({}, entries, [{ program, actual, verdict }]);

    expect(report.probes.example).toMatchObject({ transpilation: actual, passed: false });
  });
});
