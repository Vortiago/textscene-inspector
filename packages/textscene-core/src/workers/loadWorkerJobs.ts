import { memoisedImport, type LazyImport } from '../resources/memoisedImport';
import type { WORKER_JOBS } from './jobs';

export type WorkerJobTable = typeof WORKER_JOBS;

/** The job table, imported on first use: it bundles `fastnoise-lite`, which a page with a worker never runs otherwise. */
export const loadWorkerJobs: LazyImport<WorkerJobTable> = memoisedImport(() =>
  import('./jobs').then((module) => module.WORKER_JOBS)
);
