import type { TracedJobName } from './importSteps';
import type { WorkerMeasurement } from './protocol';
import { jobBuffers } from './jobBuffers';

export interface JobAttempt {
  path: 'worker' | 'in-thread' | 'sync';
  workers: number;
  startMs: number;
  startupMs: number | null;
  postedMs: number | null;
  executionStartMs: number | null;
  executionMs: number | null;
  endMs: number | null;
  residualMs: number | null;
  copiedInputBytes: number;
  transferredInputBytes: number;
  transferredOutputBytes: number | null;
  copiedOutputBytes: number | null;
  outcome: 'pending' | 'success' | 'failed' | 'cancelled' | 'start-failed' | 'send-failed' | 'worker-error';
}

export interface JobDelivery {
  index: number;
  view: number;
  revision: number;
  requestedMs: number;
  deliveredMs: number | null;
  staleMs: number | null;
  firstUploadMs: number | null;
  lastUploadMs: number | null;
  lastUploadAtFrameMs?: number | null;
  uploadCpuMs: number | null;
  uploads: number;
  uploadBytes: number;
  uploadDelivery?: number;
  frameSource?: 'light-atlas' | 'decal-atlas' | 'projector-atlas' | 'area-light-atlas' | 'padded-atlas';
  frameJob?: number;
  firstFrame: number | null;
  frameRevision: number | null;
  frameMs: number | null;
}

export interface JobRecord {
  id: number;
  kind: TracedJobName;
  queuedMs: number;
  queueDepth: number | null;
  schedule?: { bytes: number; inFlightBytes: number; active: number; cold: boolean };
  queueMs: number | null;
  attempts: JobAttempt[];
  inputBytes: number;
  outputBytes: number | null;
  outcome: 'pending' | 'success' | 'failed' | 'cancelled';
  endedMs: number | null;
  applyStartMs: number | null;
  appliedMs: number | null;
  staleReplies: number;
  deliveries: JobDelivery[];
}

export interface JobClock {
  now(): number;
  timeOrigin: number;
}

export class JobTrace {
  readonly record: JobRecord;
  /** Shared by the output and its copies. The token cannot keep a trace or receiver alive. */
  readonly origin = {};
  inputOrigin?: object;
  private active: JobAttempt | null = null;

  constructor(
    id: number,
    kind: TracedJobName,
    input: unknown,
    readonly clock: JobClock
  ) {
    this.record = {
      id,
      kind,
      queuedMs: clock.now(),
      queueDepth: null,
      queueMs: null,
      attempts: [],
      inputBytes: jobBuffers[kind].input(input as never),
      outputBytes: null,
      outcome: 'pending',
      endedMs: null,
      applyStartMs: null,
      appliedMs: null,
      staleReplies: 0,
      deliveries: [],
    };
  }

  start(path: JobAttempt['path'], workers: number): void {
    const startMs = this.clock.now();
    this.record.queueMs ??= startMs - this.record.queuedMs;
    this.active = {
      path,
      workers,
      startMs,
      startupMs: null,
      postedMs: null,
      executionStartMs: null,
      executionMs: null,
      endMs: null,
      residualMs: null,
      copiedInputBytes: 0,
      transferredInputBytes: 0,
      transferredOutputBytes: null,
      copiedOutputBytes: null,
      outcome: 'pending',
    };
    this.record.attempts.push(this.active);
  }

  post(workers?: number): void {
    const attempt = this.active!;
    if (workers !== undefined) attempt.workers = workers;
    attempt.postedMs = this.clock.now();
    attempt.startupMs = attempt.postedMs - attempt.startMs;
    attempt.copiedInputBytes = this.record.inputBytes;
  }

  retry(reason: 'start-failed' | 'send-failed' | 'worker-error', workers?: number): void {
    const attempt = this.active!;
    if (workers !== undefined) attempt.workers = workers;
    attempt.endMs = this.clock.now();
    attempt.startupMs ??= attempt.endMs - attempt.startMs;
    attempt.outcome = reason;
    if (reason === 'send-failed') {
      attempt.copiedInputBytes = 0;
      attempt.postedMs = null;
    }
    this.active = null;
  }

  execute(): void {
    const attempt = this.active!;
    attempt.executionStartMs = this.clock.now();
    attempt.startupMs = attempt.executionStartMs - attempt.startMs;
  }

  finish(
    outcome: 'success' | 'failed' | 'cancelled',
    output?: unknown,
    measurement?: WorkerMeasurement
  ): void {
    const now = this.clock.now();
    const job = this.record;
    job.outcome = outcome;
    job.endedMs = now;
    job.queueMs ??= now - job.queuedMs;
    if (outcome === 'success') {
      const backing = new Set(jobBuffers[job.kind].output(output as never));
      job.outputBytes = 0;
      for (const buffer of backing) {
        job.outputBytes += buffer.byteLength;
      }
    }
    const attempt = this.active;
    if (!attempt) return;
    attempt.outcome = outcome;
    attempt.endMs = now;
    attempt.startupMs ??= now - attempt.startMs;
    if (measurement && attempt.postedMs !== null) {
      attempt.executionStartMs = measurement.timeOrigin - this.clock.timeOrigin + measurement.startMs;
      attempt.executionMs = measurement.executionMs;
      attempt.residualMs = now - attempt.postedMs - measurement.executionMs;
      attempt.transferredOutputBytes = measurement.transferredBytes;
      attempt.copiedOutputBytes = (job.outputBytes ?? 0) - measurement.transferredBytes;
    } else if (attempt.executionStartMs !== null) {
      attempt.executionMs = now - attempt.executionStartMs;
      attempt.transferredOutputBytes = 0;
      attempt.copiedOutputBytes = 0;
    }
  }

  apply<T>(wrap: () => T): T {
    this.record.applyStartMs = this.clock.now();
    try {
      const result = wrap();
      this.record.appliedMs = this.clock.now();
      return result;
    } catch (error) {
      this.record.outcome = 'failed';
      throw error;
    }
  }
}
