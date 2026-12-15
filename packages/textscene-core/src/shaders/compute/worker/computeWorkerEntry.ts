import type { ComputeProgram } from '../computeProgram.js';
import { dispatchGroups } from '../dispatchCompute.js';
import { repliedBuffers, sentError, type ComputeReply, type ComputeRequest } from './computeProtocol.js';

/** The part of a worker's global scope the compute worker uses, so a test can stand in for one. */
export interface ComputeWorkerScope {
  addEventListener(type: 'message', listener: (event: { data: ComputeRequest }) => void): void;
  postMessage(reply: ComputeReply, transfer: Transferable[]): void;
}

/** Answers each request the page sends, one at a time, in the order they arrive. */
export function installComputeWorker(scope: ComputeWorkerScope): void {
  const programs = new Map<number, ComputeProgram>();
  scope.addEventListener('message', ({ data: request }) => {
    if (request.kind === 'program') programs.set(request.id, request.program);
    else if (request.kind === 'forget') programs.delete(request.id);
    else {
      const reply = replyTo(request, programs);
      scope.postMessage(reply, reply.ok ? repliedBuffers(reply.output) : []);
    }
  });
}

function replyTo(
  request: ComputeRequest & { kind: 'dispatch' },
  programs: ReadonlyMap<number, ComputeProgram>
): ComputeReply {
  const program = programs.get(request.program);
  if (!program)
    return {
      job: request.job,
      ok: false,
      error: { name: 'Error', message: `expected program ${request.program} on the worker, found none` },
    };
  try {
    const output = dispatchGroups(program, request.dispatch, request.range, {
      ownsBytes: true,
      recordsWrites: request.recordsWrites,
    });
    return { job: request.job, ok: true, output };
  } catch (error) {
    return { job: request.job, ok: false, error: sentError(error) };
  }
}
