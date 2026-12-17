import type { SourcePosition } from '../../language/shadingLanguageError.js';
import { spendSteps, type RunState } from './frame.js';
import type { Value } from './lanes.js';
import { walkStepsOf } from './valueBudget.js';
import { cloned, zeroValue, type StructOf } from './values.js';

/** Gives a fresh copy of a zero value on each call. */
export type ZeroCopier = (run: RunState) => Value;

/** A fresh zero of `type` on each call, its lanes spent as steps; the zero is built at the first call. */
export function zeroCopierFor(
  type: string,
  arraySize: number | undefined,
  structOf: StructOf,
  position: SourcePosition
): ZeroCopier {
  let zero: Value | undefined;
  const zeroOnce = () => (zero ??= zeroValue(type, arraySize, structOf));
  const steps = walkStepsOf(type, arraySize, structOf);
  if (steps === 0) return () => cloned(zeroOnce());
  return (run) => {
    spendSteps(run, steps, position);
    return cloned(zeroOnce());
  };
}

/** A deep copy of `value`, its `steps` lanes spent first. */
export function copied(run: RunState, value: Value, steps: number, position: SourcePosition): Value {
  if (steps !== 0) spendSteps(run, steps, position);
  return cloned(value);
}
