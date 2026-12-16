import type { DrawSpend } from '../../template/compute/chunkedDraws.js';
import type { ComputeProgram } from '../computeProgram.js';
import { mainWork } from './boundedLoops.js';

/** The steps a drawn invocation spends: its loop trips and statement parts, and one for itself. */
export const invocationSteps = (program: ComputeProgram): number => 1 + mainWork(program);

/** Thrown between chunks: the draws stop there, and the run goes to the CPU path's exact count. */
export class DrawStepLimitError extends Error {
  constructor(readonly limit: number) {
    super(`the draws would run more than ${limit} steps: loop passes and statement parts`);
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
