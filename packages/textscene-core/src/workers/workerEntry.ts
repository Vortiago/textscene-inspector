import { isWorkerJobName, WORKER_JOBS, type WorkerJob } from './jobs';
import { readJobRequest, toJobError, type WorkerJobReply } from './protocol';

/**
 * The part of a worker's global scope the protocol uses. It is structural, so
 * core compiles against the DOM library and a host casts `self` in one line.
 */
export interface WorkerJobScope {
  addEventListener(type: 'message', listener: (event: { data: unknown }) => void): void;
  postMessage(message: WorkerJobReply, transfer: Transferable[]): void;
}

export function installWorkerJobs(scope: WorkerJobScope): void {
  scope.addEventListener('message', ({ data }) => {
    const request = readJobRequest(data);
    if (!request) return;
    const { id, job, input } = request;
    if (!isWorkerJobName(job)) {
      scope.postMessage({ id, ok: false, error: toJobError(new Error(`unknown worker job "${job}"`)) }, []);
      return;
    }
    // The registry's per-job types meet the untyped message here, once.
    const entry = WORKER_JOBS[job] as WorkerJob<unknown, unknown>;
    const measurement = request.measure
      ? {
          timeOrigin: performance.timeOrigin,
          startMs: performance.now(),
          executionMs: 0,
          transferredBytes: 0,
        }
      : null;
    try {
      const output = entry.run(input);
      if (measurement) measurement.executionMs = performance.now() - measurement.startMs;
      const transfer = entry.transfer(output);
      const reply: WorkerJobReply = { id, ok: true, output };
      if (measurement) {
        for (const buffer of transfer)
          if (buffer instanceof ArrayBuffer) measurement.transferredBytes += buffer.byteLength;
        reply.measurement = measurement;
      }
      scope.postMessage(reply, transfer);
    } catch (error) {
      const reply: WorkerJobReply = { id, ok: false, error: toJobError(error) };
      if (measurement) {
        measurement.executionMs = performance.now() - measurement.startMs;
        measurement.transferredBytes = 0;
        reply.measurement = measurement;
      }
      scope.postMessage(reply, []);
    }
  });
}
