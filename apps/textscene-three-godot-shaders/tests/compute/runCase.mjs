import * as compute from '../../../../packages/textscene-core/src/shaders/compute/index.ts';
import { runCaseWith } from './consumer/page/caseRun.mjs';

/** The case run in this thread, as the in-thread path of the package runs it. */
export const runCase = (spec) =>
  runCaseWith(compute, spec, (program, dispatch) => compute.dispatchCompute(program, dispatch));
