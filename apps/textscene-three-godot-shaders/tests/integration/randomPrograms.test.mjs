import { beforeEach, describe, expect, it, vi } from 'vitest';
import { reduceProgram } from '../random/reduce.mjs';
import { runOnPage } from './pageRun.mjs';
import { compareRandomOutputs, compareRandomPrograms, newDifferences } from './randomPrograms.mjs';

vi.mock('./pageRun.mjs', () => ({ runOnPage: vi.fn() }));
vi.mock('../random/reduce.mjs', () => ({ reduceProgram: vi.fn() }));

const program = { name: 'example', source: 'float probe(float a) { return a; }' };
const entries = { example: { results: [['80000000']] } };

beforeEach(() => {
  vi.resetAllMocks();
  runOnPage.mockResolvedValue({ bits: [0] });
});

describe('generated program comparisons', () => {
  it('compares all outputs and reports the original failure without reducing it', async () => {
    const results = await compareRandomOutputs({}, [program], entries);

    expect(reduceProgram).not.toHaveBeenCalled();
    expect(newDifferences(results)).toHaveLength(1);
    expect(newDifferences(results)[0]).toContain(`source: ${program.source}`);
  });

  it('keeps the first mismatch when it reports a smaller expression', async () => {
    reduceProgram.mockResolvedValue({ source: 'smaller' });
    const results = await compareRandomPrograms({}, [program], entries);

    expect(newDifferences(results)[0]).toContain('reduced: smaller');
    expect(newDifferences(results)[0]).toContain('Godot 80000000, transpilation 00000000');
  });

  it('does not reduce a matching program', async () => {
    runOnPage.mockResolvedValue({ bits: [0x80000000] });
    const results = await compareRandomPrograms({}, [program], entries);

    expect(newDifferences(results)).toEqual([]);
    expect(reduceProgram).not.toHaveBeenCalled();
  });

  it('reports a refusal without reducing it to a different error', async () => {
    runOnPage.mockResolvedValue({ error: 'refused', isRefusal: true });
    const results = await compareRandomPrograms({}, [program], entries);

    expect(newDifferences(results)[0]).toContain('refused');
    expect(reduceProgram).not.toHaveBeenCalled();
  });
});
