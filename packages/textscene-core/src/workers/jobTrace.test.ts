import { afterEach, describe, expect, it, vi } from 'vitest';
import * as logger from '@textscene/utils/logger';
import { JobRecorder } from '../r3f/frameProfile/jobRecorder';
import { fastNoiseLiteOf } from '../resources/noise/fastnoiselite/fastNoiseLite.testkit';
import { NOISE_PIXEL_CASES } from '../resources/textures/noisetexture2d/pixelCases.testkit';
import { decodeNoiseTexture3D } from '../resources/textures/noisetexture3d/decode';
import { FakeWorker } from './fakeWorker.testkit';
import { WORKER_JOBS } from './jobs';
import { WorkerJobRunner } from './WorkerJobRunner';

const field = NOISE_PIXEL_CASES[0]!;
const volume = {
  tex: decodeNoiseTexture3D({ width: '4', height: '3', depth: '5' }),
  noise: fastNoiseLiteOf({}),
  colorRamp: null,
};
const atlas = {
  pixels: { width: 1, height: 1, data: new Uint16Array(32).subarray(1, 5) },
  layout: {
    margins: { x: 0, y: 0 },
    separation: { x: 0, y: 0 },
    textureRegionSize: { x: 1, y: 1 },
    textureSize: { width: 1, height: 1 },
    tiles: new Map(),
  },
};
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function recording() {
  let tick = 0;
  const recorder = new JobRecorder(() => 7, { now: () => tick, timeOrigin: performance.timeOrigin - 5 });
  return {
    recorder,
    at: (ms: number) => {
      tick = ms;
    },
  };
}

function answer(worker: FakeWorker, start: number, end: number) {
  const now = vi.spyOn(performance, 'now').mockReturnValueOnce(start).mockReturnValueOnce(end);
  worker.respond();
  now.mockRestore();
}

afterEach(() => vi.restoreAllMocks());

describe('worker job measurements', () => {
  it('joins shifted origins for overlapping workers and separates execution, queue, overhead and late application', async () => {
    const { recorder, at } = recording();
    const slow = new FakeWorker(),
      fast = new FakeWorker();
    const runner = new WorkerJobRunner({ createWorker: () => slow });
    const other = new WorkerJobRunner({ createWorker: () => fast });
    const a = recorder.create('noise-texture-2d', field)!;
    const first = runner.run('noise-texture-2d', field, undefined, a);
    at(1);
    const b = recorder.create('padded-atlas', atlas)!;
    const second = other.run('padded-atlas', atlas, undefined, b);
    at(2);
    const c = recorder.create('noise-texture-3d', volume)!;
    const third = runner.run('noise-texture-3d', volume, undefined, c);
    at(4);
    await settle();
    expect(slow.held[0]).toMatchObject({ measure: true });
    at(15);
    answer(fast, 4, 8);
    const padded = await second;
    at(19);
    b.apply(() => {
      at(21);
      return padded;
    });
    at(36);
    answer(slow, 2, 28);
    const { levels } = await first;
    at(40);
    await settle();
    at(50);
    answer(slow, 36, 40);
    expect((await third).texels.byteLength).toBe(60);
    const { jobs, summary } = recorder.snapshot();
    const bytes = levels.reduce((sum, l) => sum + l.data.byteLength, 0);
    expect(summary).toMatchObject({
      jobs: 3,
      attempts: 3,
      measured: 3,
      peak: 2,
      overlapMs: 4,
      executionMs: 34,
    });
    expect(jobs[0]).toMatchObject({
      queueDepth: 0,
      queueMs: 0,
      outputBytes: bytes,
      attempts: [
        {
          path: 'worker',
          workers: 1,
          startupMs: 4,
          postedMs: 4,
          executionStartMs: 7,
          executionMs: 26,
          residualMs: 6,
          transferredOutputBytes: bytes,
          copiedOutputBytes: 0,
        },
      ],
    });
    expect(jobs[1]).toMatchObject({
      inputBytes: 64,
      outputBytes: 72,
      endedMs: 15,
      applyStartMs: 19,
      appliedMs: 21,
      attempts: [
        {
          copiedInputBytes: 64,
          transferredInputBytes: 0,
          transferredOutputBytes: 72,
          executionMs: 4,
          residualMs: 7,
        },
      ],
    });
    expect(jobs[2]).toMatchObject({
      queueDepth: 1,
      queueMs: 34,
      outputBytes: 60,
      attempts: [{ startMs: 36, startupMs: 0, executionMs: 4, transferredOutputBytes: 60 }],
    });
  });

  it('keeps cancellation before dispatch separate from a terminated job and its late reply', async () => {
    const { recorder, at } = recording();
    const worker = new FakeWorker();
    const runner = new WorkerJobRunner({ createWorker: () => worker });
    const request = (signal?: AbortSignal) =>
      runner.run('noise-texture-2d', field, signal, recorder.create('noise-texture-2d', field));
    const before = new AbortController();
    before.abort();
    await expect(request(before.signal)).rejects.toMatchObject({ name: 'AbortError' });
    at(2);
    const running = request();
    const queued = new AbortController();
    at(3);
    const waiting = request(queued.signal);
    at(5);
    await settle();
    at(7);
    queued.abort();
    await expect(waiting).rejects.toMatchObject({ name: 'AbortError' });
    at(20);
    runner.dispose();
    await expect(running).rejects.toMatchObject({ name: 'AbortError' });
    at(25);
    worker.respond();
    const { jobs, summary } = recorder.snapshot();
    expect(summary).toMatchObject({
      cancelled: 3,
      discarded: 3,
      stale: 1,
      measured: 0,
      executionMs: null,
      discardedUnmeasured: 1,
      discardedMs: null,
      discardedInFlightMs: 18,
      peak: null,
    });
    expect(jobs[0]).toMatchObject({ attempts: [], endedMs: 0, queueMs: 0 });
    expect(jobs[1]).toMatchObject({
      staleReplies: 1,
      outputBytes: null,
      attempts: [
        {
          path: 'worker',
          outcome: 'cancelled',
          postedMs: 5,
          endMs: 20,
          executionMs: null,
          residualMs: null,
          transferredOutputBytes: null,
        },
      ],
    });
    expect(jobs[2]).toMatchObject({ attempts: [], queueDepth: 1, queuedMs: 3, endedMs: 7, queueMs: 4 });
  });

  it.each(['start-failed', 'worker-error', 'send-failed'] as const)(
    'keeps one logical job after %s',
    async (reason) => {
      const { recorder, at } = recording();
      vi.spyOn(logger, 'warn').mockImplementation(() => {});
      const worker = new FakeWorker();
      const fail = () => {
        throw new Error('res://private-input');
      };
      if (reason === 'send-failed') vi.spyOn(worker, 'postMessage').mockImplementation(fail);
      const runner = new WorkerJobRunner({ createWorker: reason === 'start-failed' ? fail : () => worker });
      const trace = recorder.create('padded-atlas', atlas);
      const result = runner.run('padded-atlas', atlas, undefined, trace);
      at(3);
      await settle();
      if (reason === 'worker-error') worker.fail('res://private-input');
      at(10);
      expect(await result).toEqual(WORKER_JOBS['padded-atlas'].run(atlas));
      const report = recorder.snapshot(true);
      expect(report.summary).toMatchObject({ jobs: 1, attempts: 2, failed: 0, measured: 1 });
      expect(report.jobs[0]).toMatchObject({
        outcome: 'success',
        attempts: [
          {
            path: 'worker',
            outcome: reason,
            workers: reason === 'start-failed' ? 0 : 1,
            copiedInputBytes: reason === 'worker-error' ? 64 : 0,
            executionMs: null,
          },
          {
            path: 'in-thread',
            workers: 0,
            outcome: 'success',
            executionMs: 0,
            copiedInputBytes: 0,
            transferredOutputBytes: 0,
          },
        ],
      });
      expect(JSON.stringify(report)).not.toMatch(/private-input|pixels|layout/);
    }
  );

  it('reports a failed execution without copying its error, source or pixels into the trace', async () => {
    const { recorder, at } = recording();
    const worker = new FakeWorker();
    const runner = new WorkerJobRunner({ createWorker: () => worker });
    const result = runner.run(
      'noise-texture-3d',
      volume,
      undefined,
      recorder.create('noise-texture-3d', volume)
    );
    vi.spyOn(WORKER_JOBS['noise-texture-3d'], 'run').mockImplementationOnce(() => {
      throw new RangeError('res://path');
    });
    await settle();
    at(11);
    answer(worker, 2, 4);
    await expect(result).rejects.toThrow('res://path');
    const report = recorder.snapshot(true);
    expect(report.jobs[0]).toMatchObject({
      outcome: 'failed',
      outputBytes: null,
      attempts: [{ executionMs: 2, residualMs: 9, transferredOutputBytes: 0 }],
    });
    expect(JSON.stringify(report)).not.toMatch(/res:|texels|colorRamp/);
  });

  it('leaves the protocol and worker clock alone with no recorder', async () => {
    const worker = new FakeWorker();
    const runner = new WorkerJobRunner({ createWorker: () => worker });
    const result = runner.run('padded-atlas', atlas);
    await settle();
    expect(worker.held).toEqual([{ id: 1, job: 'padded-atlas', input: atlas }]);
    const now = vi.spyOn(performance, 'now');
    worker.respond();
    const count = now.mock.calls.length;
    now.mockRestore();
    expect(count).toBe(0);
    expect(await result).toEqual(WORKER_JOBS['padded-atlas'].run(atlas));
  });
});
