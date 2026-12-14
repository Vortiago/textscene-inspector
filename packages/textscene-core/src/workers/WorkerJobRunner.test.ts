/**
 * The page side of the job protocol: one lazily started worker serves jobs in
 * order, an abort drops or terminates its job, and any failure to start a worker
 * falls back to running the same job in-thread.
 */
import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import * as logger from '@textscene/utils/logger';
import {
  levelHashes,
  NOISE_PIXEL_CASES,
  PINNED_LEVEL_HASHES,
  PINNED_PIXEL_HASHES,
} from '../resources/textures/noisetexture2d/pixelCases.testkit';
import { FakeWorker } from './fakeWorker.testkit';
import { WORKER_JOBS } from './jobs';
import * as jobTable from './loadWorkerJobs';
import { WorkerJobRunner } from './WorkerJobRunner';

const [firstCase, secondCase] = NOISE_PIXEL_CASES;
if (!firstCase || !secondCase) throw new Error('expected at least two noise pixel cases');

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

/** Lets pending promise callbacks and timers run. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warn = vi.spyOn(logger, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  warn.mockRestore();
});

/** A runner over fake workers, and every worker it has started. */
function runnerWithFakes() {
  const workers: FakeWorker[] = [];
  const runner = new WorkerJobRunner({
    createWorker: () => {
      const worker = new FakeWorker();
      workers.push(worker);
      return worker;
    },
  });
  return { runner, workers };
}

describe('WorkerJobRunner through a worker', () => {
  it('resolves a job with the bytes the job computes', async () => {
    const { runner, workers } = runnerWithFakes();
    const result = runner.run('noise-texture-2d', firstCase);
    await settle();
    workers[0]?.respond();

    expect(sha256((await result).levels[0]!.data)).toBe(PINNED_PIXEL_HASHES[firstCase.name]);
  });

  it('starts no worker before the first job', () => {
    const { workers } = runnerWithFakes();
    expect(workers).toHaveLength(0);
  });

  it('serves jobs in order through one worker', async () => {
    const { runner, workers } = runnerWithFakes();
    const first = runner.run('noise-texture-2d', firstCase);
    const second = runner.run('noise-texture-2d', secondCase);
    await settle();
    expect(workers[0]?.held).toHaveLength(1);
    workers[0]?.respond();
    await first;
    await settle();
    workers[0]?.respond();

    expect(sha256((await second).levels[0]!.data)).toBe(PINNED_PIXEL_HASHES[secondCase.name]);
    expect(workers).toHaveLength(1);
  });

  it("rejects with the job's own error class", async () => {
    const { runner, workers } = runnerWithFakes();
    const run = vi.spyOn(WORKER_JOBS['noise-texture-2d'], 'run').mockImplementation(() => {
      throw new RangeError('Array buffer allocation failed');
    });
    const result = runner.run('noise-texture-2d', firstCase);
    await settle();
    workers[0]?.respond();
    run.mockRestore();

    await expect(result).rejects.toBeInstanceOf(RangeError);
  });
});

describe('WorkerJobRunner after a synchronous send failure', () => {
  function failFirstSend() {
    const worker = new FakeWorker();
    let markAttempt!: () => void;
    const attempted = new Promise<void>((resolve) => {
      markAttempt = resolve;
    });
    const send = vi.spyOn(worker, 'postMessage').mockImplementationOnce(() => {
      markAttempt();
      throw new DOMException('could not clone input', 'DataCloneError');
    });
    const runner = new WorkerJobRunner({ createWorker: () => worker });
    return { runner, worker, send, attempted };
  }

  it('builds the failed job in-thread and sends the next queued job through the same worker', async () => {
    const { runner, worker, send } = failFirstSend();
    const first = runner.run('noise-texture-2d', firstCase);
    const second = runner.run('noise-texture-2d', secondCase);

    expect(levelHashes((await first).levels)).toEqual(PINNED_LEVEL_HASHES[firstCase.name]);
    await settle();
    expect(send.mock.calls).toEqual([
      [{ id: 1, job: 'noise-texture-2d', input: firstCase }],
      [{ id: 2, job: 'noise-texture-2d', input: secondCase }],
    ]);
    expect(worker.terminated).toBe(false);
    worker.respond();
    expect(levelHashes((await second).levels)).toEqual(PINNED_LEVEL_HASHES[secondCase.name]);
  });

  it('rejects a failed in-thread build and still advances the queue', async () => {
    const { runner, worker } = failFirstSend();
    const error = new RangeError('noise size 0');
    const run = vi.spyOn(WORKER_JOBS['noise-texture-2d'], 'run').mockImplementationOnce(() => {
      throw error;
    });
    onTestFinished(() => run.mockRestore());
    const first = runner.run('noise-texture-2d', firstCase);
    const second = runner.run('noise-texture-2d', secondCase);

    await expect(first).rejects.toBe(error);
    await settle();
    expect(run).toHaveBeenCalledOnce();
    worker.respond();
    expect(levelHashes((await second).levels)).toEqual(PINNED_LEVEL_HASHES[secondCase.name]);
  });

  it('ignores a stale reply and avoids a second fallback if the worker also fails', async () => {
    const { runner, worker, attempted } = failFirstSend();
    const load = vi.spyOn(jobTable, 'loadWorkerJobs');
    onTestFinished(() => load.mockRestore());
    const result = runner.run('noise-texture-2d', firstCase);
    await attempted;
    worker.held.push({ id: 1, job: 'noise-texture-2d', input: secondCase });
    worker.respond();
    worker.fail('worker script refused');

    expect(levelHashes((await result).levels)).toEqual(PINNED_LEVEL_HASHES[firstCase.name]);
    await settle();
    expect(load).toHaveBeenCalledOnce();
    expect(worker.terminated).toBe(true);
  });

  it.each(['before it starts', 'as the jobs load'])(
    'skips a fallback aborted %s and keeps the worker',
    async (when) => {
      const { runner, worker, attempted } = failFirstSend();
      const run = vi.spyOn(WORKER_JOBS['noise-texture-2d'], 'run');
      onTestFinished(() => run.mockRestore());
      const controller = new AbortController();
      const first = runner.run('noise-texture-2d', firstCase, controller.signal);
      const second = runner.run('noise-texture-2d', secondCase);
      await attempted;
      if (when === 'before it starts') controller.abort();
      else {
        const load = vi.spyOn(jobTable, 'loadWorkerJobs').mockImplementationOnce(async () => {
          controller.abort();
          return WORKER_JOBS;
        });
        onTestFinished(() => load.mockRestore());
      }

      await expect(first).rejects.toMatchObject({ name: 'AbortError' });
      await settle();
      expect(run).not.toHaveBeenCalled();
      expect(worker.terminated).toBe(false);
      worker.respond();
      expect(levelHashes((await second).levels)).toEqual(PINNED_LEVEL_HASHES[secondCase.name]);
    }
  );

  it('disposes the worker and cancels both the pending fallback and the queued job', async () => {
    const { runner, worker, send, attempted } = failFirstSend();
    const run = vi.spyOn(WORKER_JOBS['noise-texture-2d'], 'run');
    onTestFinished(() => run.mockRestore());
    const first = runner.run('noise-texture-2d', firstCase);
    const second = runner.run('noise-texture-2d', secondCase);
    await attempted;
    runner.dispose();

    await expect(first).rejects.toMatchObject({ name: 'AbortError' });
    await expect(second).rejects.toMatchObject({ name: 'AbortError' });
    await settle();
    expect(run).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledOnce();
    expect(worker.terminated).toBe(true);
  });
});

describe('WorkerJobRunner cancellation', () => {
  it('rejects an already-aborted job without posting it', async () => {
    const { runner, workers } = runnerWithFakes();
    const result = runner.run('noise-texture-2d', firstCase, AbortSignal.abort());

    await expect(result).rejects.toMatchObject({ name: 'AbortError' });
    expect(workers).toHaveLength(0);
  });

  it('drops a queued job that is aborted before its turn', async () => {
    const { runner, workers } = runnerWithFakes();
    const controller = new AbortController();
    const first = runner.run('noise-texture-2d', firstCase);
    const second = runner.run('noise-texture-2d', secondCase, controller.signal);
    const secondAborted = expect(second).rejects.toMatchObject({ name: 'AbortError' });
    controller.abort();
    await settle();
    workers[0]?.respond();
    await first;
    await settle();

    await secondAborted;
    expect(workers[0]?.held).toHaveLength(0);
  });

  it('terminates the worker of a running job, and starts a new one for the next job', async () => {
    const { runner, workers } = runnerWithFakes();
    const controller = new AbortController();
    const first = runner.run('noise-texture-2d', firstCase, controller.signal);
    const second = runner.run('noise-texture-2d', secondCase);
    await settle();
    controller.abort();

    await expect(first).rejects.toMatchObject({ name: 'AbortError' });
    expect(workers[0]?.terminated).toBe(true);
    await settle();
    workers[1]?.respond();
    expect(sha256((await second).levels[0]!.data)).toBe(PINNED_PIXEL_HASHES[secondCase.name]);
  });

  it('terminates a worker that finishes starting after its job was aborted, and does not fall back', async () => {
    const started: FakeWorker[] = [];
    let finishStarting: (() => void) | undefined;
    const runner = new WorkerJobRunner({
      createWorker: () =>
        new Promise<FakeWorker>((resolve) => {
          finishStarting = () => {
            const worker = new FakeWorker();
            started.push(worker);
            resolve(worker);
          };
        }),
    });
    const controller = new AbortController();
    const result = runner.run('noise-texture-2d', firstCase, controller.signal);
    await settle();
    controller.abort();
    await expect(result).rejects.toMatchObject({ name: 'AbortError' });
    finishStarting?.();
    await settle();

    expect(started[0]?.terminated).toBe(true);
    expect(warn).not.toHaveBeenCalled();
  });

  it('ignores an abort after the job has finished', async () => {
    const { runner, workers } = runnerWithFakes();
    const controller = new AbortController();
    const result = runner.run('noise-texture-2d', firstCase, controller.signal);
    await settle();
    workers[0]?.respond();
    await result;
    controller.abort();

    expect(workers[0]?.terminated).toBe(false);
  });

  it('terminates its worker on dispose', async () => {
    const { runner, workers } = runnerWithFakes();
    const result = runner.run('noise-texture-2d', firstCase);
    await settle();
    runner.dispose();

    expect(workers[0]?.terminated).toBe(true);
    await expect(result).rejects.toMatchObject({ name: 'AbortError' });
  });
});

describe('WorkerJobRunner after release', () => {
  it('stops the worker that a job after the release starts, once that job ends', async () => {
    const { runner, workers } = runnerWithFakes();
    runner.release();
    const result = runner.run('noise-texture-2d', firstCase);
    await settle();
    workers[0]?.respond();
    await result;

    expect(workers[0]?.terminated).toBe(true);
  });

  it('keeps the worker between jobs again after retain', async () => {
    const { runner, workers } = runnerWithFakes();
    runner.release();
    runner.retain();
    const result = runner.run('noise-texture-2d', firstCase);
    await settle();
    workers[0]?.respond();
    await result;

    expect(workers[0]?.terminated).toBe(false);
  });
});

describe('WorkerJobRunner in-thread fallback', () => {
  it('runs in-thread when the host gives no worker, with no warning', async () => {
    const runner = new WorkerJobRunner();
    const { levels } = await runner.run('noise-texture-2d', firstCase);

    expect(sha256(levels[0]!.data)).toBe(PINNED_PIXEL_HASHES[firstCase.name]);
    expect(warn).not.toHaveBeenCalled();
  });

  it('runs in a later task, so an abort before it starts skips the job', async () => {
    const runner = new WorkerJobRunner();
    const run = vi.spyOn(WORKER_JOBS['noise-texture-2d'], 'run');
    const controller = new AbortController();
    const result = runner.run('noise-texture-2d', firstCase, controller.signal);
    controller.abort();

    await expect(result).rejects.toMatchObject({ name: 'AbortError' });
    expect(run).not.toHaveBeenCalled();
    run.mockRestore();
  });

  it("rejects with the job's own error when it throws in-thread", async () => {
    const run = vi.spyOn(WORKER_JOBS['noise-texture-2d'], 'run').mockImplementation(() => {
      throw new RangeError('noise size 0');
    });
    const result = new WorkerJobRunner().run('noise-texture-2d', firstCase);

    await expect(result).rejects.toThrow(RangeError);
    run.mockRestore();
  });

  it('skips a job aborted while the in-thread jobs load', async () => {
    vi.resetModules();
    let releaseJobs = () => {};
    const jobsLoaded = new Promise<void>((resolve) => (releaseJobs = resolve));
    const run = vi.fn();
    vi.doMock('./jobs', async () => {
      await jobsLoaded;
      return { WORKER_JOBS: { 'noise-texture-2d': { run, transfer: () => [] } } };
    });
    onTestFinished(() => vi.doUnmock('./jobs'));
    const { WorkerJobRunner: FreshRunner } = await import('./WorkerJobRunner');
    const controller = new AbortController();
    const result = new FreshRunner().run('noise-texture-2d', firstCase, controller.signal);
    await settle();
    controller.abort();
    releaseJobs();

    await expect(result).rejects.toMatchObject({ name: 'AbortError' });
    await settle();
    expect(run).not.toHaveBeenCalled();
  });

  it.each([
    [
      'throws',
      () => {
        throw new Error('blocked by CSP');
      },
    ],
    ['rejects', () => Promise.reject(new Error('blocked by CSP'))],
  ])('falls back once, with one warning, when the factory %s', async (_label, createWorker) => {
    const runner = new WorkerJobRunner({ createWorker });
    const first = await runner.run('noise-texture-2d', firstCase);
    const second = await runner.run('noise-texture-2d', secondCase);

    expect(sha256(first.levels[0]!.data)).toBe(PINNED_PIXEL_HASHES[firstCase.name]);
    expect(sha256(second.levels[0]!.data)).toBe(PINNED_PIXEL_HASHES[secondCase.name]);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('falls back when the worker raises an error event, and re-runs the job in-thread', async () => {
    const { runner, workers } = runnerWithFakes();
    const result = runner.run('noise-texture-2d', firstCase);
    await settle();
    workers[0]?.fail('worker script refused');

    expect(sha256((await result).levels[0]!.data)).toBe(PINNED_PIXEL_HASHES[firstCase.name]);
    expect(workers[0]?.terminated).toBe(true);
    await runner.run('noise-texture-2d', secondCase);
    expect(workers).toHaveLength(1);
    expect(warn).toHaveBeenCalledTimes(1);
  });
});
