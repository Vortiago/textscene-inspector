import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { caseHash } from '../../../../scripts/godot-probes/compute/record.mjs';
import { COMPUTE_CASES } from './cases.mjs';
import { compareCases } from './compare.mjs';
import { runCase } from './runCase.mjs';

const ANSWERS = JSON.parse(readFileSync(new URL('./godot-compute-answers.json', import.meta.url), 'utf8'));

const comparisons = await compareCases(COMPUTE_CASES, ANSWERS, runCase, caseHash);

describe("the CPU dispatch against Godot's recorded compute answers", () => {
  it.each(comparisons.map((comparison) => [comparison.name, comparison]))('%s', (_name, comparison) => {
    expect(comparison.mismatch).toBeUndefined();
  });
});
