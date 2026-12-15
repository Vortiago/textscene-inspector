import type { DrawSpend } from '../../template/compute/chunkedDraws.js';
import type { ComputeProgram } from '../computeProgram.js';
import { mainTrips } from './boundedLoops.js';

/** The steps a drawn invocation spends: its loop trips, and one for itself, so no draw is free. */
export const invocationSteps = (program: ComputeProgram): number => 1 + mainTrips(program);

/** Thrown between chunks: the draws stop there, and the run goes to the CPU path's exact count. */
export class DrawStepLimitError extends Error {
  constructor(readonly limit: number) {
    super(`the draws would run more than ${limit} loop passes and calls`);
    this.name = 'DrawStepLimitError';
  }
}

/** Spends `stepsPerInvocation` for each invocation a chunk draws, refusing the chunk past `stepLimit`. */
export function stepBudget(stepLimit: number, stepsPerInvocation: number): DrawSpend {
  let steps = 0;
  return (invocations) => {
    steps += invocations * stepsPerInvocation;
    if (steps > stepLimit) throw new DrawStepLimitError(stepLimit);
  };
}
