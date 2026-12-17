import source from 'virtual:compute-worker-source';
import type { ComputeWorker, CreateComputeWorker } from '../computeRunner.js';

/** Written once, by the first worker started; every later worker loads the same script. */
let scriptUrl: string | undefined;

/** Starts the compute worker the build embeds, from a blob URL, as the texture worker starts (ADR-0042). */
export const startComputeWorker: CreateComputeWorker = () => {
  scriptUrl ??= URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
  return new Worker(scriptUrl) as unknown as ComputeWorker;
};
