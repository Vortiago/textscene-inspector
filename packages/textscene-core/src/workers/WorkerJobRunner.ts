import { warn } from '@textscene/utils/logger';
import { perObject } from '@textscene/utils/perObject';
import type { WorkerJobInput, WorkerJobName, WorkerJobOutput } from './jobs';
import { fromJobError, type WorkerJobReply, type WorkerJobRequest } from './protocol';
import { abortError, startLocalJob } from './localJob';
import type { JobTrace } from './jobTrace';
import { jobCost } from './jobCost';
import { jobPolicy, type JobPolicy, type JobWidth } from './jobPolicy';

export interface JobWorker {
  addEventListener(
    type: 'message' | 'error' | 'messageerror',
    listener: (event: { data?: unknown; message?: string }) => void
  ): void;
  postMessage(message: WorkerJobRequest): void;
  terminate(): void;
}

export type CreateJobWorker = () => JobWorker | Promise<JobWorker>;

interface Owner {
  fallback: boolean;
}

interface QueuedJob {
  id: number;
  name: WorkerJobName;
  input: unknown;
  owner: Owner;
  bytes: number;
  texels: number;
  signal?: AbortSignal;
  resolve: (output: unknown) => void;
  reject: (error: unknown) => void;
  onAbort: () => void;
  settled: boolean;
  trace?: JobTrace;
  cancelLocal?: () => void;
}

interface Connection {
  worker: JobWorker;
  sent?: Map<number, WeakRef<JobTrace>>;
}

interface Slot {
  connection?: Connection;
  job?: QueuedJob;
  startup?: { expired: boolean };
}

// The deadline covers the factory only. Once posted, a job can take as long as its input requires.
const STARTUP_MS = 10_000;

// Every provider in the page uses the same factory. A custom host owns a separate set of workers.
const shared = perObject((_factory: CreateJobWorker) => ({ pool: null as WorkerPool | null }));

export class WorkerJobRunner {
  private readonly pool: WorkerPool;
  private owner: Owner = { fallback: false };
  private released = false;
  private leased = false;

  constructor({ createWorker, width = 'auto' }: { createWorker?: CreateJobWorker; width?: JobWidth } = {}) {
    const policy = jobPolicy(createWorker ? width : 1, globalThis.navigator?.hardwareConcurrency);
    if (!createWorker) this.pool = new WorkerPool(policy);
    else {
      const group = shared(createWorker);
      this.pool = group.pool ??= new WorkerPool(policy, createWorker);
      if (this.pool.policy.requested !== width)
        throw new Error('A worker factory has one concurrency policy');
    }
  }

  run<Name extends WorkerJobName>(
    name: Name,
    input: WorkerJobInput<Name>,
    signal?: AbortSignal,
    trace?: JobTrace
  ): Promise<WorkerJobOutput<Name>> {
    if (!this.released && !signal?.aborted) this.retain();
    return this.pool.run(this.owner, name, input, signal, trace);
  }

  dispose(): void {
    this.pool.cancel(this.owner);
    this.owner = { fallback: false };
    this.dropLease();
  }

  release(): void {
    // Another provider can still hold a build. Only the final holder aborts its signal.
    this.released = true;
    this.dropLease();
  }

  private dropLease(): void {
    if (this.leased) this.pool.release();
    this.leased = false;
  }

  retain(): void {
    this.released = false;
    if (!this.leased) this.pool.retain();
    this.leased = true;
  }
}

class WorkerPool {
  private readonly queue: QueuedJob[] = [];
  private readonly slots: Slot[] = [];
  private readonly acquired = new WeakSet<JobWorker>();
  private nextId = 1;
  private leases = 0;

  constructor(
    readonly policy: JobPolicy,
    private readonly createWorker?: CreateJobWorker
  ) {}

  retain(): void {
    this.leases++;
  }

  release(): void {
    this.leases--;
    this.closeIfIdle();
  }

  private closeIfIdle(): void {
    if (this.leases || this.queue.length || this.slots.some((slot) => slot.job)) return;
    for (const slot of this.slots) this.stop(slot);
    // Unresolved factories still count against the width, but must not keep idle workers alive.
    if (!this.slots.some((slot) => slot.startup)) this.slots.length = 0;
  }

  run<Name extends WorkerJobName>(
    owner: Owner,
    name: Name,
    input: WorkerJobInput<Name>,
    signal?: AbortSignal,
    trace?: JobTrace
  ): Promise<WorkerJobOutput<Name>> {
    return new Promise((resolve, reject) => {
      if (trace) trace.record.queueDepth = this.queue.length + this.slots.filter((slot) => slot.job).length;
      if (signal?.aborted) {
        trace?.finish('cancelled');
        reject(abortError());
        return;
      }
      const { bytes, texels } = jobCost[name](input as never);
      const job: QueuedJob = {
        id: this.nextId++,
        name,
        input,
        owner,
        bytes: Number.isSafeInteger(bytes) && bytes >= 0 ? bytes : Number.MAX_SAFE_INTEGER,
        texels,
        trace,
        signal,
        resolve: resolve as (output: unknown) => void,
        reject,
        onAbort: () => this.abort(job),
        settled: false,
      };
      signal?.addEventListener('abort', job.onAbort, { once: true });
      this.queue.push(job);
      this.pump();
    });
  }

  cancel(owner: Owner): void {
    for (const job of this.queue.filter((j) => j.owner === owner)) this.abort(job, false);
    for (const slot of this.slots) if (slot.job?.owner === owner) this.abort(slot.job, false);
    this.pump();
  }

  private pump(): void {
    while (this.queue.length) {
      const job = this.queue[0]!;
      let active = 0;
      let bytes = job.bytes;
      let work = job.texels;
      let idle: Slot | undefined;
      let expired: Slot | undefined;
      for (const slot of this.slots) {
        if (slot.job) {
          active++;
          bytes += slot.job.bytes;
          work = Math.max(work, slot.job.texels);
        } else if (slot.startup) {
          if (slot.startup.expired) expired = slot;
        } else if (!idle || slot.connection) idle = slot;
      }
      // A job larger than the budget runs alone. Nothing behind it can starve it.
      if (active && bytes > this.policy.byteLimit) break;
      if (!idle?.connection && active && (work < this.policy.growthTexels || job.owner.fallback)) break;
      if (!idle) {
        if (this.slots.length < this.policy.width) this.slots.push((idle = {}));
        else if (expired) idle = expired;
        else break;
      }
      this.queue.shift();
      idle.job = job;
      const worker = this.createWorker && !idle.startup && (!job.owner.fallback || idle.connection);
      if (job.trace)
        job.trace.record.schedule = {
          bytes: job.bytes,
          inFlightBytes: bytes,
          active: active + 1,
          cold: !!worker && !idle.connection,
        };
      if (worker) {
        job.trace?.start('worker', this.liveCount());
        if (idle.connection) this.post(idle, idle.connection, job);
        else void this.start(idle);
      } else this.local(idle, job);
    }
    this.closeIfIdle();
  }

  private liveCount(): number {
    return this.slots.filter((slot) => slot.connection).length;
  }

  private async start(slot: Slot): Promise<void> {
    const startup = { expired: false };
    slot.startup = startup;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      // Releases in the same task can cancel a build before its factory runs.
      await Promise.resolve();
      if (!slot.job) return;
      timer = setTimeout(() => {
        // The unresolved factory still occupies worker capacity. Only local work may reuse its slot.
        startup.expired = true;
        this.failedStart(slot, 'Worker startup timed out');
        this.pump();
      }, STARTUP_MS);
      const worker = await this.createWorker!();
      // Even a cancelled acquisition claims its worker. Other slots must never post to it after termination.
      if (this.acquired.has(worker)) throw new Error('Worker factory returned a previously acquired worker');
      this.acquired.add(worker);
      // Read the job after acquisition so a stuck factory cannot retain cancelled inputs.
      const job = slot.job;
      if (startup.expired || !job) {
        worker.terminate();
        return;
      }
      const connection = { worker };
      slot.connection = connection;
      worker.addEventListener('message', ({ data }) => this.reply(slot, connection, data));
      worker.addEventListener('error', ({ message }) => this.lost(slot, connection, message));
      worker.addEventListener('messageerror', () => this.lost(slot, connection, 'Unreadable worker reply'));
      this.post(slot, connection, job);
    } catch (error) {
      if (!startup.expired) this.failedStart(slot, error);
    } finally {
      clearTimeout(timer);
      slot.startup = undefined;
      this.pump();
    }
  }

  private failedStart(slot: Slot, error: unknown): void {
    const job = slot.job;
    if (!job) return;
    this.stop(slot);
    job.trace?.retry('start-failed', this.liveCount());
    this.retryLocal(slot, job, error);
  }

  private post(slot: Slot, connection: Connection, job: QueuedJob): void {
    try {
      const message: WorkerJobRequest = { id: job.id, job: job.name, input: job.input };
      if (job.trace) {
        message.measure = true;
        const sent = (connection.sent ??= new Map());
        if (sent.size >= 512) sent.delete(sent.keys().next().value!);
        sent.set(job.id, new WeakRef(job.trace));
        job.trace.post(this.liveCount());
      }
      job.owner.fallback = false;
      connection.worker.postMessage(message);
    } catch (error) {
      if (job.settled || job.cancelLocal) return;
      // One input can fail to clone even when the worker is healthy.
      job.trace?.retry('send-failed');
      this.local(slot, job);
      warn(`[WorkerJobRunner] Could not send ${job.name}, running it on the main thread`, error);
    }
  }

  private reply(slot: Slot, connection: Connection, data: unknown): void {
    const job = slot.job;
    const reply = data as WorkerJobReply;
    if (typeof reply?.ok !== 'boolean') return;
    if (slot.connection !== connection || !job || job.cancelLocal || job.id !== reply.id) {
      const trace = connection.sent?.get(reply.id)?.deref();
      if (trace) trace.record.staleReplies++;
      return;
    }
    job.trace?.finish(
      reply.ok ? 'success' : 'failed',
      reply.ok ? reply.output : undefined,
      reply.measurement
    );
    this.finish(job, slot);
    if (reply.ok) job.resolve(reply.output);
    else job.reject(fromJobError(reply.error));
    this.pump();
  }

  private lost(slot: Slot, connection: Connection, reason: unknown): void {
    if (slot.connection !== connection) return;
    this.stop(slot);
    const job = slot.job;
    if (!job || job.cancelLocal) return;
    job.trace?.retry('worker-error');
    this.retryLocal(slot, job, reason);
  }

  private retryLocal(slot: Slot, job: QueuedJob, reason: unknown): void {
    if (!this.liveCount()) job.owner.fallback = true;
    warn(`[WorkerJobRunner] Could not start or run ${job.name} (${String(reason)}), retrying locally`);
    this.local(slot, job);
  }

  private local(slot: Slot, job: QueuedJob): void {
    job.cancelLocal = startLocalJob(
      job.name,
      job.input,
      job.trace,
      (output) => {
        this.finish(job, slot);
        job.resolve(output);
        this.pump();
      },
      (error) => {
        this.finish(job, slot);
        job.reject(error);
        this.pump();
      }
    );
  }

  private abort(job: QueuedJob, pump = true): void {
    if (job.settled) return;
    job.trace?.finish('cancelled');
    const queued = this.queue.indexOf(job);
    if (queued >= 0) this.queue.splice(queued, 1);
    const slot = this.slots.find((s) => s.job === job);
    job.cancelLocal?.();
    if (slot && !job.cancelLocal) this.stop(slot);
    this.finish(job, slot);
    job.reject(abortError());
    if (pump) this.pump();
  }

  private stop(slot: Slot): void {
    const connection = slot.connection;
    slot.connection = undefined;
    connection?.worker.terminate();
  }

  private finish(job: QueuedJob, slot?: Slot): void {
    job.settled = true;
    job.signal?.removeEventListener('abort', job.onAbort);
    if (slot) slot.job = undefined;
  }
}
