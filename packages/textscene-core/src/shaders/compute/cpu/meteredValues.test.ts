import { describe, expect, it } from 'vitest';
import { StepLimitError, type RunState } from './frame.js';
import type { Value } from './lanes.js';
import { copied, zeroCopierFor } from './meteredValues.js';
import type { StructOf } from './values.js';

const NO_STRUCTS: StructOf = () => undefined;

const POSITION = { file: 'metered.glsl', line: 4, column: 2 };

/** A run with `stepLimit` steps; a copier reads no other field of it. */
const runWithLimit = (stepLimit: number) => ({ steps: 0, stepLimit }) as RunState;

/** An array of 20 floats: past the 16 lanes a copy walks free, so it costs 24 steps. */
const COSTLY_ARRAY_STEPS = 24;

describe('zeroCopierFor', () => {
  it('gives a fresh zero on each call, so a write to one leaves the next', () => {
    const copier = zeroCopierFor('vec2', undefined, NO_STRUCTS, POSITION);
    const run = runWithLimit(10);
    const first = copier(run) as number[];
    first[0] = 7;
    expect(copier(run)).toEqual([0, 0]);
  });

  it('spends no steps on a small value', () => {
    const run = runWithLimit(10);
    zeroCopierFor('mat4', undefined, NO_STRUCTS, POSITION)(run);
    expect(run.steps).toBe(0);
  });

  it('spends the steps of a large value on each call', () => {
    const copier = zeroCopierFor('float', 20, NO_STRUCTS, POSITION);
    const run = runWithLimit(1000);
    copier(run);
    copier(run);
    expect(run.steps).toBe(2 * COSTLY_ARRAY_STEPS);
  });

  it('refuses a call that spends past the step limit', () => {
    const copier = zeroCopierFor('float', 20, NO_STRUCTS, POSITION);
    expect(() => copier(runWithLimit(COSTLY_ARRAY_STEPS - 1))).toThrow(StepLimitError);
  });

  it('refuses a type that has no zero value when it is made', () => {
    expect(() => zeroCopierFor('sampler2D', undefined, NO_STRUCTS, POSITION)).toThrow(
      'expected a value type or a struct, got sampler2D'
    );
  });
});

describe('copied', () => {
  it('copies a value deeply, so a write to the copy leaves the original', () => {
    const original: Value = [[1, 2], [3]];
    const copy = copied(runWithLimit(10), original, 0, POSITION) as Value[][];
    copy[0]![0] = 9;
    expect(original).toEqual([[1, 2], [3]]);
  });

  it('spends no steps when the copy costs none', () => {
    const run = runWithLimit(10);
    copied(run, [1], 0, POSITION);
    expect(run.steps).toBe(0);
  });

  it('spends the steps it is given', () => {
    const run = runWithLimit(10);
    copied(run, [1], 5, POSITION);
    expect(run.steps).toBe(5);
  });

  it('refuses a copy that spends past the step limit', () => {
    expect(() => copied(runWithLimit(4), [1], 5, POSITION)).toThrow(StepLimitError);
  });

  it('allows a copy that spends exactly the limit', () => {
    expect(() => copied(runWithLimit(5), [1], 5, POSITION)).not.toThrow();
  });
});
