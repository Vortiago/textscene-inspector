import { memoisedImport, type LazyImport } from '../resources/memoisedImport';
import type { WORKER_JOBS } from './jobs';

export type WorkerJobTable = typeof WORKER_JOBS;

/** Imported on first use: the jobs bundle `fastnoise-lite`, which stays off the first paint. */
export const loadWorkerJobs: LazyImport<WorkerJobTable> = memoisedImport(() =>
  import('./jobs').then((module) => module.WORKER_JOBS)
);
