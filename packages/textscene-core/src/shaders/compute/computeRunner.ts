import { perObject } from '@textscene/utils/perObject';
import { groupBatches, mergedBytes } from './batches.js';
import { bindingBytesOf, bindingsBySlot } from './bindingSlots.js';
import { checkedDispatch } from './checkDispatch.js';
import { shownValue } from './shownValue.js';
import { workgroupSizeOf, type ComputeProgram } from './computeProgram.js';
import type { GroupRange } from './cpu/runDispatch.js';
import type { SpecialisableProgram } from './cpu/specialisedStage.js';
import { StepLimitError } from './cpu/frame.js';
import {
  DEFAULT_STEP_LIMIT,
  dispatchChecked,
  groupCountOf,
  invocationCount,
  type ComputeResult,
  type GroupsResult,
  withBindingBytes,
} from './dispatchCompute.js';
import type { ComputeBinding, ComputeDispatch } from './dispatchTypes.js';
import { hasCrossGroupAtomics } from './groupIndependence.js';
import type { ComputeGpu } from './webgl2/webgl2Compute.js';
import { messageOf } from '@textscene/utils/logger';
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

/** How a host starts a compute worker. It may throw, and the dispatch then rejects. */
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

/** The binding bytes the batches of one dispatch copy in all: each batch copies each binding and a mask. */
const BATCH_BYTES_AT_MOST = 2 ** 26;

/** A clone is about 150 bytes a token, Godot's largest program 2,732 tokens: a larger one gets one worker. */
const COPIED_PROGRAM_TOKENS_AT_MOST = 2 ** 14;

/** A worker keeps this many programs; an older one is forgotten. */
const PROGRAMS_PER_WORKER = 8;

/** The tokens of the programs a worker keeps, about 10 MiB of clones: past it, the oldest go. */
const TOKENS_PER_WORKER = 2 ** 16;

/** An id per program, for as long as the program lives. */
let nextProgramId = 1;
const programIdOf = perObject((_program: ComputeProgram) => nextProgramId++);

interface Pending {
  readonly resolve: (output: GroupsResult) => void;
  readonly reject: (error: Error) => void;
}

/** One started worker: the programs it holds, newest last, and the job it runs. */
class WorkerSlot {
  /** The ids and tokens of the programs the worker holds, newest last. */
  private readonly programs: { readonly id: number; readonly tokens: number }[] = [];
  private heldTokens = 0;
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
    const known = this.programs.findIndex((held) => held.id === id);
    if (known !== -1) {
      this.programs.push(...this.programs.splice(known, 1));
      return;
    }
    this.worker.postMessage({ kind: 'program', id, program });
    const tokens = tokensOf(program);
    this.programs.push({ id, tokens });
    this.heldTokens += tokens;
    while (this.programs.length > 1 && this.isPastBounds()) this.forgetOldest();
  }

  private isPastBounds(): boolean {
    return this.programs.length > PROGRAMS_PER_WORKER || this.heldTokens > TOKENS_PER_WORKER;
  }

  private forgetOldest(): void {
    const oldest = this.programs.shift()!;
    this.heldTokens -= oldest.tokens;
    this.worker.postMessage({ kind: 'forget', id: oldest.id });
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

/** A dispatch never falls back to this thread: a runaway loop there would block the page past any abort. */
const unavailableWorker = (cause: string) => new Error(`expected the compute worker, got ${cause}`);

const abortError = () => new DOMException('The compute dispatch was aborted', 'AbortError');

/** `workers` as a count, as a fraction would split the groups into more batches than it asks for. */
function checkedWorkerCount(workers: number): number {
  if (!Number.isInteger(workers) || workers < 1)
    throw new RangeError(`expected a whole number of workers of at least 1, found ${shownValue(workers)}`);
  return workers;
}

/** Runs CPU dispatches in turn over a pool of workers, split by workgroup unless an atomic orders groups. */
export class ComputeRunner {
  private readonly createWorker: CreateComputeWorker | undefined;
  private readonly gpu: ComputeGpu | undefined;
  private readonly workerCount: number;
  /** Started on demand; a slot is cleared by an abort, a worker error and `release`. */
  private readonly slots: (WorkerSlot | undefined)[] = [];
  /** A runner made without a worker factory runs in the calling thread, as Node and tests do. */
  private readonly isInThread: boolean;
  /** The dispatch before the next one, which waits for it. */
  private queue: Promise<unknown> = Promise.resolve();
  private nextJob = 1;

  constructor(options: ComputeRunnerOptions = {}) {
    this.createWorker = options.createWorker;
    this.gpu = options.gpu;
    this.workerCount = checkedWorkerCount(options.workers ?? DEFAULT_WORKERS);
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
    this.stopSlots(this.slots.length, abortError());
    this.gpu?.release?.();
  }

  private async runNow(
    program: ComputeProgram,
    given: ComputeDispatch,
    signal: AbortSignal | undefined
  ): Promise<ComputeResult> {
    if (signal?.aborted) throw abortError();
    const dispatch = checkedDispatch(program, given);
    let gpuReason = this.gpu && dispatch.trace ? TRACE_REASON : this.gpu?.reasonAgainst(program, dispatch);
    let gpuResult: ComputeResult | undefined;
    if (this.gpu && gpuReason === undefined) {
      try {
        gpuResult = await this.gpu.run(program, dispatch);
      } catch (error) {
        gpuReason = `its run failed: ${messageOf(error)}`;
      }
    }
    // An abort during the GPU run fired while nothing listened for it.
    if (signal?.aborted) throw abortError();
    if (gpuResult) return gpuResult;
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
    if (this.isInThread) return dispatchChecked(program, dispatch);
    const ranges = this.rangesOf(program, dispatch);
    const onAbort = () => this.stopSlots(ranges.length, abortError());
    signal?.addEventListener('abort', onAbort, { once: true });
    try {
      const parts = await this.batchesOf(program, dispatch, ranges, signal);
      // An abort after the last answer stops no worker, so nothing else rejects the dispatch.
      if (signal?.aborted) throw abortError();
      return {
        ...mergedResult(program, dispatch, parts),
        path: 'cpu workers',
        reason: reasonOf(program, parts.length),
      };
    } catch (error) {
      this.stopSlots(ranges.length, error as Error);
      throw error;
    } finally {
      signal?.removeEventListener('abort', onAbort);
    }
  }

  /** Each batch spends a share of the step limit; past it, one worker runs the whole dispatch again. */
  private async batchesOf(
    program: ComputeProgram,
    dispatch: ComputeDispatch,
    ranges: readonly GroupRange[],
    signal: AbortSignal | undefined
  ): Promise<GroupsResult[]> {
    if (ranges.length === 1)
      return [await this.slotAt(0).run(program, dispatch, ranges[0]!, this.nextJob++, false)];
    const stepLimit = Math.floor((dispatch.stepLimit ?? DEFAULT_STEP_LIMIT) / ranges.length);
    const shared = { ...dispatch, stepLimit };
    try {
      return await Promise.all(
        ranges.map((range, index) => this.slotAt(index).run(program, shared, range, this.nextJob++, true))
      );
    } catch (error) {
      if (!(error instanceof StepLimitError)) throw error;
      this.stopSlots(ranges.length, error);
      // The abort fired while the step limit stopped the batches, so its listener ended no whole run.
      if (signal?.aborted) throw abortError();
      const whole = { first: 0, end: ranges.at(-1)!.end };
      return [await this.slotAt(0).run(program, dispatch, whole, this.nextJob++, false)];
    }
  }

  private rangesOf(program: ComputeProgram, dispatch: ComputeDispatch): GroupRange[] {
    const groups = groupCountOf(dispatch);
    if (hasCrossGroupAtomics(program)) return [{ first: 0, end: groups }];
    const invocations = invocationCount(workgroupSizeOf(program, dispatch), groups);
    const batches = Math.min(
      this.workerCount,
      Math.ceil(invocations / INVOCATIONS_PER_BATCH_AT_LEAST),
      Math.max(1, Math.floor(BATCH_BYTES_AT_MOST / bindingBytesOf(dispatch.bindings))),
      tokensOf(program) > COPIED_PROGRAM_TOKENS_AT_MOST ? 1 : this.workerCount
    );
    return groupBatches(groups, batches);
  }

  private slotAt(index: number): WorkerSlot {
    const started = this.slots[index];
    if (started) return started;
    let worker: ComputeWorker;
    try {
      worker = this.createWorker!();
    } catch (error) {
      throw unavailableWorker(String(error));
    }
    const slot = new WorkerSlot(worker, (failed, message) => this.onWorkerError(failed, message));
    this.slots[index] = slot;
    return slot;
  }

  /** A worker that fails to load raises `error` and never answers; one that has answered fails its job. */
  private onWorkerError(slot: WorkerSlot, message: string): void {
    const index = this.slots.indexOf(slot);
    if (index === -1) return;
    this.stop(index, slot.hasReplied ? new Error(message) : unavailableWorker(message));
  }

  private stopSlots(count: number, reason: Error): void {
    for (let index = 0; index < count; index++) this.stop(index, reason);
  }

  private stop(index: number, reason: Error): void {
    const slot = this.slots[index];
    if (!slot) return;
    this.slots[index] = undefined;
    slot.worker.terminate();
    slot.fail(reason);
  }
}

const tokensOf = (program: SpecialisableProgram): number => program.preprocessed?.tokens.length ?? 0;

function reasonOf(program: ComputeProgram, batches: number): string {
  if (hasCrossGroupAtomics(program))
    return 'an atomic on a buffer or an image can order workgroups, so one worker ran them all';
  return batches === 1
    ? 'too few invocations to split, or bindings or a program too large to copy to more workers, so one worker ran every workgroup'
    : `no atomic on a buffer or an image, so ${batches} workers ran the workgroups in batches`;
}

/** The batches' writes merged in group order, and their costs summed. */
function mergedResult(
  program: ComputeProgram,
  dispatch: ComputeDispatch,
  parts: readonly GroupsResult[]
): GroupsResult {
  if (parts.length === 1) return parts[0]!;
  const given = bindingsBySlot(program.slots, dispatch);
  const bindings = parts[0]!.bindings.map((first, slot): ComputeBinding => {
    return withBindingBytes(
      given[slot]!,
      (_original, element) =>
        mergedBytes(
          parts.map((part) => {
            const written = part.bindings[slot]!;
            const bytes = written.images?.[element]?.bytes ?? written.image?.bytes ?? written.buffer!;
            return { bytes, written: part.writes![slot]![element] };
          })
        ),
      first
    );
  });
  const firstInvalidAccess = parts.find((part) => part.firstInvalidAccess)?.firstInvalidAccess;
  const trace = parts.find((part) => part.trace)?.trace;
  return {
    bindings,
    statistics: {
      groups: sum(parts, (part) => part.statistics.groups),
      invocations: sum(parts, (part) => part.statistics.invocations),
      steps: sum(parts, (part) => part.statistics.steps),
    },
    invalidAccesses: sum(parts, (part) => part.invalidAccesses),
    ...(firstInvalidAccess ? { firstInvalidAccess } : {}),
    ...(trace ? { trace } : {}),
  };
}

const sum = <T>(items: readonly T[], of: (item: T) => number) =>
  items.reduce((total, item) => total + of(item), 0);
