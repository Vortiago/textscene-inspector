import { warn } from '@textscene/utils/logger';
import { memoisedImport } from '../resources/memoisedImport';
import type { CreateJobWorker, WorkerJobRunner } from './WorkerJobRunner';
import { jobImport } from './jobImport';
import { pageJobPolicy } from './jobPolicy';
import { abortError, startLocalJob } from './localJob';

const loadRunner = memoisedImport(() =>
  import('./WorkerJobRunner').then(
    (m) => m.WorkerJobRunner,
    (error: unknown) => {
      warn('[WorkerJobRunner] Unable to load the pool, running jobs on the main thread', error);
      return null;
    }
  )
);
const onRunner = jobImport(loadRunner);

export type ResourceJobs = Pick<WorkerJobRunner, 'run' | 'release' | 'retain' | 'dispose'>;

export function resourceJobs(createWorker?: CreateJobWorker): ResourceJobs {
  let runner: WorkerJobRunner | undefined;
  let released = false;
  let pending: Set<() => void> | undefined;
  return {
    run(name, input, signal, trace) {
      // All providers join the same import promise in order, including those with a warm runner.
      return new Promise((resolve, reject) => {
        let stop: (() => void) | undefined;
        function done() {
          pending?.delete(abort);
          signal?.removeEventListener('abort', abort);
        }
        function abort() {
          done();
          stop?.();
          trace?.finish('cancelled');
          reject(abortError());
        }
        if (signal?.aborted) {
          abort();
          return;
        }
        (pending ??= new Set()).add(abort);
        signal?.addEventListener('abort', abort, { once: true });
        const policy = pageJobPolicy(true);
        function fallback() {
          stop = startLocalJob(
            name,
            input,
            trace,
            (output) => {
              done();
              resolve(output);
            },
            (error) => {
              done();
              reject(error);
            }
          );
        }
        stop = onRunner(
          (Runner) => {
            if (!Runner) return fallback();
            runner ??= new Runner({ createWorker, width: policy.requested });
            if (released) runner.release();
            const result = runner.run(name, input, signal, trace);
            done();
            resolve(result);
          },
          (error) => {
            warn('[WorkerJobRunner] Unable to start the pool, running the job on the main thread', error);
            fallback();
          }
        );
      });
    },
    retain() {
      released = false;
      runner?.retain();
    },
    release() {
      released = true;
      runner?.release();
    },
    dispose() {
      pending?.forEach((abort) => abort());
      runner?.dispose();
    },
  };
}

export const inThreadJobRunner = resourceJobs();
