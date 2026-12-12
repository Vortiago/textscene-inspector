import { beforeEach, describe, expect, it, vi } from 'vitest';
import { runOnPage } from '../integration/pageRun.mjs';
import { compareRandomPrograms, newDifferences } from '../integration/randomPrograms.mjs';
import { reduceProgram } from './reduce.mjs';
import { comparisonReport } from './report.mjs';

vi.mock('../integration/pageRun.mjs', () => ({ runOnPage: vi.fn() }));
vi.mock('./reduce.mjs', () => ({ reduceProgram: vi.fn() }));

const program = { name: 'example', source: 'float probe(float a) { return a; }' };
const entry = {
  source: program.source,
  inputs: [['80000000', '40000000']],
  results: [['80000000'], ['40000000']],
};
const entries = { example: entry };

beforeEach(() => {
  vi.resetAllMocks();
  runOnPage.mockResolvedValue({ bits: [0, 0x40000001] });
});

describe('generated shader reports', () => {
  it('retains both mismatches, including the sign of zero and the lane after it', async () => {
    const results = await compareRandomPrograms({}, [program], entries, { reduce: false });
    const run = { seed: 99, godot: '4.6.3', adapter: 'device', browser: 'test' };
    const report = comparisonReport(run, entries, results);

    expect(report).toMatchObject({
      ...run,
      probes: {
        example: { ...entry, transpilation: ['00000000', '40000001'], passed: false, mismatches: 2 },
      },
    });
  });

  it('keeps matching lanes and the original NaN bits', async () => {
    runOnPage.mockResolvedValue({ bits: [0xffc00001] });
    const expected = { example: { ...entry, results: [['7fc00000']] } };
    const results = await compareRandomPrograms({}, [program], expected);

    expect(comparisonReport({}, expected, results).probes.example).toMatchObject({
      passed: true,
      results: [['7fc00000']],
      transpilation: ['ffc00001'],
    });
  });

  it('preserves refusals and their errors', async () => {
    const refusal = { isRefusal: true, error: 'cannot translate' };
    runOnPage.mockResolvedValue(refusal);
    const results = await compareRandomPrograms({}, [program], entries);

    expect(comparisonReport({}, entries, results).probes.example).toMatchObject({
      transpilation: refusal,
      passed: false,
    });
  });

  it('skips just the reduction and still reports a failure', async () => {
    const results = await compareRandomPrograms({}, [program], entries, { reduce: false });

    expect(reduceProgram).not.toHaveBeenCalled();
    expect(newDifferences(results)).toHaveLength(1);
    expect(newDifferences(results)[0]).toContain(`source: ${program.source}`);
  });

  it('reduces by default while recording the original input', async () => {
    reduceProgram.mockResolvedValue({ source: 'smaller' });
    const results = await compareRandomPrograms({}, [program], entries);

    expect(newDifferences(results)[0]).toContain('reduced: smaller');
    expect(comparisonReport({}, entries, results).probes.example.source).toBe(program.source);
  });
});
