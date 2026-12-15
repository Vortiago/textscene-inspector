import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { caseHash } from '../../../../../scripts/godot-probes/compute/record.mjs';
import { compareCases } from '../compare.mjs';
import { runCase } from '../runCase.mjs';
import { KNOWN_COMPUTE_DIFFERENCES } from './knownComputeDifferences.mjs';
import { COMPUTE_CASES } from './randomComputeCases.mjs';

const ANSWERS = JSON.parse(readFileSync(new URL('./godot-random-answers.json', import.meta.url), 'utf8'));

const comparisons = await compareCases(COMPUTE_CASES, ANSWERS, runCase, caseHash);
const isKnown = (comparison) => comparison.name in KNOWN_COMPUTE_DIFFERENCES;

describe("the shading language's random programs as compute dispatches, against Godot", () => {
  it.each(comparisons.filter((comparison) => !isKnown(comparison)).map((c) => [c.name, c]))(
    '%s',
    (_name, comparison) => {
      expect(comparison.mismatch).toBeUndefined();
    }
  );

  it('lists as a known difference only a program that still differs', () => {
    const matching = comparisons.filter((comparison) => isKnown(comparison) && comparison.matches);
    expect(matching.map((comparison) => comparison.name)).toEqual([]);
  });
});
