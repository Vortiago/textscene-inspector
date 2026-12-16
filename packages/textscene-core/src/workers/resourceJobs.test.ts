// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as logger from '@textscene/utils/logger';
import { JobRecorder } from '../r3f/frameProfile/jobRecorder';
import { NOISE_PIXEL_CASES } from '../resources/textures/noisetexture2d/pixelCases.testkit';
import { FakeWorker } from './fakeWorker.testkit';
import { WORKER_JOBS } from './jobs';

const name = 'noise-texture-2d';
const field = NOISE_PIXEL_CASES[0]!;

beforeEach(() => {
  vi.resetModules();
  vi.spyOn(logger, 'warn').mockImplementation(() => {});
  vi.spyOn(logger, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.doUnmock('./WorkerJobRunner');
  vi.doUnmock('./jobs');
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function blocked(): never {
  throw new Error('chunk unavailable');
}

describe('deferred job runner', () => {
  it.each(['dispose', 'release'] as const)(
    'closes idle workers on final %s without forgetting an unresolved factory',
    async (action) => {
      vi.stubGlobal('navigator', { hardwareConcurrency: 8 });
      const { configureJobWorkers } = await import('./jobPolicy');
      configureJobWorkers(2);
      const { resourceJobs } = await import('./resourceJobs');
      const first = new FakeWorker();
      const late = new FakeWorker();
      const fresh = new FakeWorker();
      let resolve!: (worker: FakeWorker) => void;
      const pending = new Promise<FakeWorker>((done) => (resolve = done));
      const start = vi.fn().mockReturnValueOnce(first).mockReturnValueOnce(pending).mockReturnValue(fresh);
      const owner = resourceJobs(start);
      const other = resourceJobs(start);
      const control = new AbortController();
      const done = owner.run(name, field);
      const held = owner.run(name, field, control.signal);
      await vi.dynamicImportSettled();
      expect(start).toHaveBeenCalledTimes(2);
      first.respond();
      await done;
      owner[action]();
      if (action === 'release') {
        expect(first.terminated).toBe(false);
        control.abort();
      }
      await expect(held).rejects.toMatchObject({ name: 'AbortError' });
      expect(first.terminated).toBe(true);

      const jobs = [1, 2, 3].map(() => other.run(name, field));
      await vi.dynamicImportSettled();
      expect(start).toHaveBeenCalledTimes(3);
      for (const job of jobs) {
        expect(fresh.held).toHaveLength(1);
        fresh.respond();
        await job;
      }
      other.dispose();
      expect(fresh.terminated).toBe(true);
      resolve(late);
      await vi.dynamicImportSettled();
      expect(late.terminated).toBe(true);
      expect(late.held).toHaveLength(0);
    }
  );

  it('preserves width-one submission order across new and warm providers', async () => {
    const { configureJobWorkers } = await import('./jobPolicy');
    configureJobWorkers(1);
    const { resourceJobs } = await import('./resourceJobs');
    const worker = new FakeWorker();
    const hold = worker.postMessage.bind(worker);
    const post = vi.spyOn(worker, 'postMessage').mockImplementation((request) => {
      hold(request);
      queueMicrotask(() => worker.respond());
    });
    const start = vi.fn(() => worker);
    const stop = vi.spyOn(worker, 'terminate');
    const owners = Array.from({ length: 5 }, () => resourceJobs(start));
    let seed = 0;
    for (const batch of [[0], [1, 0], [2, 0, 3, 1, 4, 2]]) {
      await Promise.all(
        batch.map((i) => owners[i]!.run(name, { ...field, noise: { ...field.noise, seed: ++seed } }))
      );
    }
    owners.forEach((owner) => owner.release());
    expect(start).toHaveBeenCalledTimes(1);
    expect(stop).toHaveBeenCalledTimes(1);
    expect(post.mock.calls).toMatchObject(
      Array.from({ length: 9 }, (_, i) => [{ input: { noise: { seed: i + 1 } } }])
    );
  });

  it('measures depth only on entry to a shared pool, even after its import is warm', async () => {
    const { configureJobWorkers } = await import('./jobPolicy');
    configureJobWorkers(1);
    const { resourceJobs } = await import('./resourceJobs');
    const worker = new FakeWorker();
    const start = () => worker;
    const first = resourceJobs(start);
    const second = resourceJobs(start);
    let now = 1;
    const recorder = new JobRecorder(() => 1, { now: () => now, timeOrigin: performance.timeOrigin });
    const request = (owner: typeof first, signal?: AbortSignal) =>
      owner.run(name, field, signal, recorder.create(name, field));
    const depths = () => recorder.snapshot().jobs.map((job) => job.queueDepth);
    const cold = new AbortController();
    const running = request(first);
    const early = request(second, cold.signal);
    const waiting = request(second);
    expect(depths()).toEqual([null, null, null]);
    now = 4;
    cold.abort();
    await expect(early).rejects.toMatchObject({ name: 'AbortError' });
    await vi.dynamicImportSettled();
    expect(worker.held).toHaveLength(1);
    expect(depths()).toEqual([0, null, 1]);

    const warm = new AbortController();
    const pending = request(first, warm.signal);
    now = 6;
    warm.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    const queued = new AbortController();
    const late = request(second, queued.signal);
    await vi.dynamicImportSettled();
    now = 11;
    queued.abort();
    await expect(late).rejects.toMatchObject({ name: 'AbortError' });
    expect(depths()).toEqual([0, null, 1, null, 2]);
    expect(recorder.snapshot().jobs.filter((job) => job.outcome === 'cancelled')).toMatchObject([
      { queueMs: 3, endedMs: 4, attempts: [] },
      { queueMs: 2, endedMs: 6, attempts: [] },
      { queueMs: 5, endedMs: 11, attempts: [] },
    ]);
    worker.respond();
    await running;
    worker.respond();
    await waiting;
    first.dispose();
    second.dispose();
  });

  it('uses the registered local builder when only the scheduler is unavailable', async () => {
    vi.doMock('./WorkerJobRunner', blocked);
    const { resourceJobs } = await import('./resourceJobs');
    const start = vi.fn();
    const runner = resourceJobs(start);
    const recorder = new JobRecorder(() => 1);
    const trace = recorder.create(name, field);
    expect(await runner.run(name, field, undefined, trace)).toEqual(WORKER_JOBS[name].run(field));
    expect(start).not.toHaveBeenCalled();
    expect(recorder.snapshot()).toMatchObject({
      jobs: [{ queueDepth: null, attempts: [{ path: 'in-thread', workers: 0, outcome: 'success' }] }],
      summary: { pending: 0, measured: 1, failed: 0 },
    });
  });

  it.each(['worker', 'scheduler'])(
    'lets the first result cancel obsolete builds after a cold %s failure',
    async (failure) => {
      // Use native timers here. Happy DOM groups zero-delay timers into one task.
      vi.stubGlobal('navigator', { hardwareConcurrency: 8 });
      const { configureJobWorkers } = await import('./jobPolicy');
      configureJobWorkers(4);
      if (failure === 'scheduler') vi.doMock('./WorkerJobRunner', blocked);
      let started!: () => void;
      let resume!: () => void;
      const loading = new Promise<void>((resolve) => (started = resolve));
      const waiting = new Promise<void>((resolve) => (resume = resolve));
      vi.doMock('./jobs', async () => {
        started();
        await waiting;
        return { WORKER_JOBS };
      });
      const build = vi.spyOn(WORKER_JOBS[name], 'run');
      const { resourceJobs } = await import('./resourceJobs');
      const runner = resourceJobs(blocked);
      const recorder = new JobRecorder(() => 1);
      const obsolete = new AbortController();
      const results = Promise.allSettled(
        [1, 2, 3, 4].map((seed) => {
          const input = { ...field, noise: { ...field.noise, seed } };
          const job = runner.run(name, input, obsolete.signal, recorder.create(name, input));
          return seed === 1 ? job.then(() => obsolete.abort()) : job;
        })
      );
      await loading;
      // Let every retry reach the same unresolved module before any builder can run.
      await new Promise((resolve) => setTimeout(resolve, 0));
      resume();
      expect(await results).toMatchObject([
        { status: 'fulfilled' },
        ...Array(3).fill({ status: 'rejected', reason: { name: 'AbortError' } }),
      ]);
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(build.mock.calls).toMatchObject([[{ noise: { seed: 1 } }]]);
      const { jobs, summary } = recorder.snapshot();
      expect(summary).toMatchObject({ pending: 0, cancelled: 3, failed: 0 });
      for (const { attempts } of jobs) {
        expect(attempts).toHaveLength(failure === 'worker' ? 2 : 1);
        expect(attempts.at(-1)?.path).toBe('in-thread');
      }
      runner.dispose();
    }
  );

  it('settles a deferred request even when constructing the scheduler throws', async () => {
    vi.doMock('./WorkerJobRunner', () => ({
      WorkerJobRunner: class {
        constructor() {
          blocked();
        }
      },
    }));
    const { resourceJobs } = await import('./resourceJobs');
    const recorder = new JobRecorder(() => 1);
    const result = await resourceJobs().run(name, field, undefined, recorder.create(name, field));
    expect(result).toEqual(WORKER_JOBS[name].run(field));
    expect(recorder.snapshot().summary).toMatchObject({ pending: 0, measured: 1 });
  });

  it('finishes with a failure if neither the pool nor the fallback module loads', async () => {
    vi.doMock('./WorkerJobRunner', blocked);
    vi.doMock('./jobs', blocked);
    const { resourceJobs } = await import('./resourceJobs');
    const recorder = new JobRecorder(() => 1);
    await expect(resourceJobs().run(name, field, undefined, recorder.create(name, field))).rejects.toThrow();
    expect(recorder.snapshot().jobs[0]?.queueDepth).toBeNull();
    expect(recorder.snapshot().summary).toMatchObject({ pending: 0, failed: 1, measured: 0 });
  });

  it('rejects pre-cancelled work without importing or starting anything', async () => {
    const load = vi.fn(blocked);
    vi.doMock('./WorkerJobRunner', load);
    const { resourceJobs } = await import('./resourceJobs');
    const runner = resourceJobs();
    const recorder = new JobRecorder(() => 1);
    await expect(
      runner.run(name, field, AbortSignal.abort(), recorder.create(name, field))
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(load).not.toHaveBeenCalled();
    expect(recorder.snapshot().summary).toMatchObject({ pending: 0, cancelled: 1, attempts: 0 });
  });

  it.each([
    ['pool', 'abort', 'resolve'],
    ['pool', 'dispose', 'reject'],
    ['local', 'abort', 'reject'],
    ['local', 'dispose', 'resolve'],
    ['fallback', 'abort', 'resolve'],
    ['fallback', 'dispose', 'reject'],
  ])('drops the %s callbacks on %s before a late %s', async (phase, action, outcome) => {
    // Observe actual removal while the import is stuck, without depending on garbage collection.
    const imports = await import('./jobImport');
    const { jobImport } = imports;
    const detached = vi.fn();
    vi.spyOn(imports, 'jobImport').mockImplementation(<T>(load: () => Promise<T>) => {
      const subscribe = jobImport(load);
      return (...callbacks: Parameters<typeof subscribe>) => {
        const stop = subscribe(...callbacks);
        return () => {
          const removed = stop();
          detached(removed);
          return removed;
        };
      };
    });
    const path = phase === 'pool' ? './WorkerJobRunner' : './jobs';
    let started!: () => void;
    let resume!: () => void;
    const loading = new Promise<void>((resolve) => (started = resolve));
    const waiting = new Promise<void>((resolve) => (resume = resolve));
    vi.doMock(path, async () => {
      started();
      await waiting;
      if (outcome === 'reject') blocked();
      return vi.importActual(path);
    });
    if (phase === 'fallback') vi.doMock('./WorkerJobRunner', blocked);
    const { resourceJobs } = await import('./resourceJobs');
    const runner = resourceJobs();
    const controller = new AbortController();
    const recorder = new JobRecorder(() => 1);
    const result = runner.run(name, field, controller.signal, recorder.create(name, field));
    try {
      await loading;
      expect(recorder.snapshot().jobs[0]?.queueDepth).toBe(phase === 'local' ? 0 : null);
      if (action === 'dispose') runner.dispose();
      else {
        runner.release();
        controller.abort();
      }
      await expect(result).rejects.toMatchObject({ name: 'AbortError' });
      expect(detached.mock.calls).toEqual([[true]]);
    } finally {
      resume();
    }
    await vi.dynamicImportSettled();
    expect(recorder.snapshot().summary).toMatchObject({
      pending: 0,
      cancelled: 1,
      attempts: phase === 'pool' ? 0 : 1,
      failed: 0,
    });
  });

  it('cancels a signal and disposes pending jobs before the scheduler import resolves', async () => {
    let resume!: () => void;
    const waiting = new Promise<void>((resolve) => (resume = resolve));
    vi.doMock('./WorkerJobRunner', async () => {
      await waiting;
      return vi.importActual('./WorkerJobRunner');
    });
    const { resourceJobs } = await import('./resourceJobs');
    const start = vi.fn();
    const runner = resourceJobs(start);
    const controller = new AbortController();
    const recorder = new JobRecorder(() => 1);
    const request = (signal?: AbortSignal) => runner.run(name, field, signal, recorder.create(name, field));
    const first = request(controller.signal);
    const second = request();
    controller.abort();
    runner.dispose();
    try {
      await Promise.all(
        [first, second].map((job) => expect(job).rejects.toMatchObject({ name: 'AbortError' }))
      );
      expect(recorder.snapshot().summary).toMatchObject({ pending: 0, cancelled: 2, attempts: 0 });
    } finally {
      resume();
    }
    await vi.dynamicImportSettled();
    expect(start).not.toHaveBeenCalled();
  });
});
