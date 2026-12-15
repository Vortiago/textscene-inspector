import { warn } from '@textscene/utils/logger';
import { perObject } from '@textscene/utils/perObject';
import { groupBatches, mergedBytes } from './batches.js';
import { specialisedWorkgroupSize, type ComputeProgram } from './computeProgram.js';
import type { GroupRange } from './cpu/runDispatch.js';
import { StepLimitError } from './cpu/frame.js';
import {
  bindingsByKey,
  checkDispatch,
  DEFAULT_STEP_LIMIT,
  dispatchCompute,
  groupCountOf,
  invocationsOf,
  keyOf,
  type ComputeBinding,
  type ComputeDispatch,
  type ComputeResult,
  type GroupsResult,
  withBindingBytes,
} from './dispatchCompute.js';
import { hasCrossGroupAtomics } from './groupIndependence.js';
import type { ComputeGpu } from './webgl2/webgl2Compute.js';
import { messageOf } from './webgl2/webgl2Plan.js';
import { receivedError, type ComputeReply, type ComputeRequest } from './worker/computeProtocol.js';

/** The part of a `Worker` the runner uses, so a test can stand in for one. */
export interface ComputeWorker {
  addEventListener(
    type: 'message' | 'error',
    listener: (event: { data?: unknown; message?: string }) => void
  ): void;
  postMessage(message: ComputeRequest): void;
  terminate(): void;
}

/** How a host starts a compute worker. It may throw, and the runner then runs dispatches in this thread. */
export type CreateComputeWorker = () => ComputeWorker;

export interface ComputeRunnerOptions {
  readonly createWorker?: CreateComputeWorker;
  /** A GPU path, which runs each program it represents whole; the CPU path runs the rest. */
  readonly gpu?: ComputeGpu;
  /** The most workers one dispatch splits over. */
  readonly workers?: number;
}

export interface ComputeRunOptions {
  /** Stops the dispatch: its workers end, and the promise rejects with an `AbortError`. */
  readonly signal?: AbortSignal;
}

/** Four workers stop paying off at 131,072 invocations on a six-core host, as the benchmark measures. */
const DEFAULT_WORKERS = 4;

/** Below this many invocations a batch costs more in messages than it saves. */
const INVOCATIONS_PER_BATCH_AT_LEAST = 4_096;

/** A worker keeps this many programs; an older one is forgotten. */
const PROGRAMS_PER_WORKER = 8;

/** An id per program, for as long as the program lives. */
let nextProgramId = 1;
const programIdOf = perObject((_program: ComputeProgram) => nextProgramId++);

interface Pending {
  readonly resolve: (output: GroupsResult) => void;
  readonly reject: (error: Error) => void;
}

/** One started worker: the programs it holds, newest last, and the job it runs. */
class WorkerSlot {
  readonly programs: number[] = [];
  readonly pending = new Map<number, Pending>();
  /** Whether the worker has answered once: an error before that is a worker that failed to load. */
  hasReplied = false;

  constructor(
    readonly worker: ComputeWorker,
    onError: (slot: WorkerSlot, message: string) => void
  ) {
    worker.addEventListener('message', ({ data }) => this.onReply(data as ComputeReply));
    worker.addEventListener('error', ({ message }) => onError(this, message ?? 'worker error'));
  }

  run(
    program: ComputeProgram,
    dispatch: ComputeDispatch,
    range: GroupRange,
    job: number,
    recordsWrites: boolean
  ): Promise<GroupsResult> {
    this.load(program);
    return new Promise((resolve, reject) => {
      this.pending.set(job, { resolve, reject });
      const id = programIdOf(program);
      this.worker.postMessage({ kind: 'dispatch', job, program: id, dispatch, range, recordsWrites });
    });
  }

  fail(error: Error): void {
    for (const { reject } of this.pending.values()) reject(error);
    this.pending.clear();
  }

  private load(program: ComputeProgram): void {
    const id = programIdOf(program);
    const known = this.programs.indexOf(id);
    if (known !== -1) {
      this.programs.splice(known, 1);
      this.programs.push(id);
      return;
    }
    this.worker.postMessage({ kind: 'program', id, program });
    this.programs.push(id);
    if (this.programs.length > PROGRAMS_PER_WORKER)
      this.worker.postMessage({ kind: 'forget', id: this.programs.shift()! });
  }

  private onReply(reply: ComputeReply): void {
    this.hasReplied = true;
    const pending = this.pending.get(reply.job);
    if (!pending) return;
    this.pending.delete(reply.job);
    if (reply.ok) pending.resolve(reply.output);
    else pending.reject(receivedError(reply.error));
  }
}

const TRACE_REASON = 'a trace runs on the CPU';

const NO_WORKER_REASON = 'no compute worker started, so the CPU dispatch ran in this thread';

const abortError = () => new DOMException('The compute dispatch was aborted', 'AbortError');

/** Runs CPU dispatches in turn over a pool of workers, split by workgroup unless an atomic orders groups. */
export class ComputeRunner {
  private readonly createWorker: CreateComputeWorker | undefined;
  private readonly gpu: ComputeGpu | undefined;
  private readonly workerCount: number;
  /** Started on demand; a slot is cleared by an abort, a worker error and `release`. */
  private readonly slots: (WorkerSlot | undefined)[] = [];
  /** Set for good by the first worker that fails to start or load. */
  private isInThread: boolean;
  /** The dispatch before the next one, which waits for it. */
  private queue: Promise<unknown> = Promise.resolve();
  private nextJob = 1;

  constructor(options: ComputeRunnerOptions = {}) {
    this.createWorker = options.createWorker;
    this.gpu = options.gpu;
    this.workerCount = Math.max(1, options.workers ?? DEFAULT_WORKERS);
    this.isInThread = !options.createWorker;
  }

  /** Runs `dispatch` after the dispatches before it; a binding problem rejects before any work. */
  dispatch(
    program: ComputeProgram,
    dispatch: ComputeDispatch,
    options: ComputeRunOptions = {}
  ): Promise<ComputeResult> {
    const run = this.queue.then(() => this.runNow(program, dispatch, options.signal));
    this.queue = run.catch(() => undefined);
    return run;
  }

  /** Stops every worker and frees what the GPU path keeps; a later dispatch starts them again. */
  release(): void {
    this.slots.forEach((_, index) => this.stop(index, abortError()));
    this.gpu?.release?.();
  }

  private async runNow(
    program: ComputeProgram,
    dispatch: ComputeDispatch,
    signal: AbortSignal | undefined
  ): Promise<ComputeResult> {
    if (signal?.aborted) throw abortError();
    checkDispatch(program, dispatch);
    let gpuReason = this.gpu && dispatch.trace ? TRACE_REASON : this.gpu?.reasonAgainst(program);
    if (this.gpu && gpuReason === undefined) {
      try {
        return await this.gpu.run(program, dispatch);
      } catch (error) {
        gpuReason = `its run failed: ${messageOf(error)}`;
      }
    }
    const result = await this.onCpu(program, dispatch, signal);
    return gpuReason === undefined
      ? result
      : { ...result, reason: `${result.reason}; not WebGL2: ${gpuReason}` };
  }

  private async onCpu(
    program: ComputeProgram,
    dispatch: ComputeDispatch,
    signal: AbortSignal | undefined
  ): Promise<ComputeResult> {
    if (this.isInThread) return this.inThread(program, dispatch);
    const ranges = this.rangesOf(program, dispatch);
    const onAbort = () => ranges.forEach((_, index) => this.stop(index, abortError()));
    signal?.addEventListener('abort', onAbort, { once: true });
    try {
      const parts = await Promise.all(
        ranges.map((range, index) =>
          this.slotAt(index).run(program, dispatch, range, this.nextJob++, ranges.length > 1)
        )
      );
      return {
        ...mergedResult(dispatch, parts),
        path: 'cpu workers',
        reason: reasonOf(program, ranges.length),
      };
    } catch (error) {
      if (signal?.aborted || !this.isInThread) throw error;
      // A worker that failed to load: this dispatch and every later one run here, so no batch runs on.
      ranges.forEach((_, index) => this.stop(index, error as Error));
      return this.inThread(program, dispatch);
    } finally {
      signal?.removeEventListener('abort', onAbort);
    }
  }

  private inThread(program: ComputeProgram, dispatch: ComputeDispatch): ComputeResult {
    const result = dispatchCompute(program, dispatch);
    return this.createWorker ? { ...result, reason: NO_WORKER_REASON } : result;
  }

  private rangesOf(program: ComputeProgram, dispatch: ComputeDispatch): GroupRange[] {
    const groups = groupCountOf(dispatch);
    if (hasCrossGroupAtomics(program)) return [{ first: 0, end: groups }];
    const workgroupSize = specialisedWorkgroupSize(
      program,
      (id) => dispatch.specialization?.find((constant) => constant.id === id)?.value
    );
    const invocations = invocationsOf(workgroupSize, groups);
    const batches = Math.min(this.workerCount, Math.ceil(invocations / INVOCATIONS_PER_BATCH_AT_LEAST));
    return groupBatches(groups, batches);
  }

  private slotAt(index: number): WorkerSlot {
    const started = this.slots[index];
    if (started) return started;
    let worker: ComputeWorker;
    try {
      worker = this.createWorker!();
    } catch (error) {
      this.fallBack(String(error));
      throw error;
    }
    const slot = new WorkerSlot(worker, (failed, message) => this.onWorkerError(failed, message));
    this.slots[index] = slot;
    return slot;
  }

  /** A worker that fails to load raises `error` and never answers; one that has answered fails its job. */
  private onWorkerError(slot: WorkerSlot, message: string): void {
    const index = this.slots.indexOf(slot);
    if (index === -1) return;
    if (!slot.hasReplied) this.fallBack(message);
    this.stop(index, new Error(message));
  }

  private fallBack(reason: string): void {
    if (!this.isInThread)
      warn(`[ComputeRunner] No compute worker (${reason}); running dispatches in this thread`);
    this.isInThread = true;
  }

  private stop(index: number, reason: Error): void {
    const slot = this.slots[index];
    if (!slot) return;
    this.slots[index] = undefined;
    slot.worker.terminate();
    slot.fail(reason);
  }
}

function reasonOf(program: ComputeProgram, batches: number): string {
  if (hasCrossGroupAtomics(program))
    return 'an atomic on a buffer or an image can order workgroups, so one worker ran them all';
  return batches === 1
    ? 'too few invocations to split, so one worker ran every workgroup'
    : `no atomic on a buffer or an image, so ${batches} workers ran the workgroups in batches`;
}

/** The batches' writes merged in group order, and their costs summed; throws past the step limit in all. */
function mergedResult(dispatch: ComputeDispatch, parts: readonly GroupsResult[]): GroupsResult {
  if (parts.length === 1) return parts[0]!;
  const steps = sum(parts, (part) => part.statistics.steps);
  const stepLimit = dispatch.stepLimit ?? DEFAULT_STEP_LIMIT;
  if (steps > stepLimit) throw stepLimitError(parts, stepLimit);
  const byKey = bindingsByKey(dispatch);
  const bindings = parts[0]!.bindings.map((first, index): ComputeBinding => {
    const given = byKey.get(keyOf(first))!;
    return withBindingBytes(given, first, (original, element) =>
      mergedBytes(
        original,
        parts.map((part) => {
          const written = part.bindings[index]!;
          const bytes = written.images?.[element]?.bytes ?? written.image?.bytes ?? written.buffer!;
          return { bytes, written: part.writes![index]![element]! };
        })
      )
    );
  });
  const firstInvalidAccess = parts.find((part) => part.firstInvalidAccess)?.firstInvalidAccess;
  const trace = parts.find((part) => part.trace)?.trace;
  return {
    bindings,
    statistics: {
      groups: sum(parts, (part) => part.statistics.groups),
      invocations: sum(parts, (part) => part.statistics.invocations),
      steps,
    },
    invalidAccesses: sum(parts, (part) => part.invalidAccesses),
    ...(firstInvalidAccess ? { firstInvalidAccess } : {}),
    ...(trace ? { trace } : {}),
  };
}

/** The error one run in group order raises: at the last step of the batch that crosses the limit. */
function stepLimitError(parts: readonly GroupsResult[], stepLimit: number): StepLimitError {
  let steps = 0;
  const crossing = parts.find((part) => (steps += part.statistics.steps) > stepLimit) ?? parts.at(-1)!;
  return new StepLimitError(stepLimit, crossing.lastStep!);
}

const sum = <T>(items: readonly T[], of: (item: T) => number) =>
  items.reduce((total, item) => total + of(item), 0);
