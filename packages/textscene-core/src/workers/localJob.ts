import type { WorkerJobName, WorkerJobOutput } from './jobs';
import type { JobTrace } from './jobTrace';
import { jobImport } from './jobImport';
import { loadWorkerJobs } from './loadWorkerJobs';

const onJobs = jobImport(() => loadWorkerJobs());

export function abortError(): DOMException {
  return new DOMException('The worker job was aborted', 'AbortError');
}

/** @canonical tell a cancelled job's rejection from a failure */
export function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

/** @canonical cancellable execution of a procedural job on the calling thread after the current render */
export function startLocalJob<Name extends WorkerJobName>(
  name: Name,
  input: unknown,
  trace: JobTrace | undefined,
  resolve: (output: WorkerJobOutput<Name>) => void,
  reject: (error: unknown) => void
): () => void {
  trace?.start('in-thread', 0);
  function failed(error: unknown) {
    trace?.finish('failed');
    reject(error);
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stop = onJobs((jobs) => {
    // Give each result a chance to apply and cancel obsolete work even after a shared cold import.
    timer = setTimeout(() => {
      try {
        trace?.execute();
        const output = jobs[name].run(input as never) as WorkerJobOutput<Name>;
        trace?.finish('success', output);
        resolve(output);
      } catch (error) {
        failed(error);
      }
    }, 0);
  }, failed);
  return () => {
    stop();
    clearTimeout(timer);
  };
}
