import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as logger from '@textscene/utils/logger';
import { JobRecorder } from '../r3f/frameProfile/jobRecorder';
import { NOISE_PIXEL_CASES } from '../resources/textures/noisetexture2d/pixelCases.testkit';
import { FakeWorker } from './fakeWorker.testkit';
import { jobCost } from './jobCost';
import { WORKER_JOBS } from './jobs';
import { WorkerJobRunner } from './WorkerJobRunner';
import type { JobWidth } from './jobPolicy';

const plain = NOISE_PIXEL_CASES[0]!;
const inverted = NOISE_PIXEL_CASES[1]!;
const field = (size: number) => ({ ...plain, tex: { ...plain.tex, width: size, height: size } });
const nextTask = () => new Promise((resolve) => setTimeout(resolve, 0));
const aborted = (promise: Promise<unknown>) => expect(promise).rejects.toMatchObject({ name: 'AbortError' });

function group(width: JobWidth) {
  const workers: FakeWorker[] = [];
  const createWorker = () => {
    const worker = new FakeWorker();
    workers.push(worker);
    return worker;
  };
  const make = () => new WorkerJobRunner({ createWorker, width });
  return { make, workers, runner: make() };
}

beforeEach(() => {
  vi.stubGlobal('navigator', { hardwareConcurrency: 8 });
  vi.spyOn(logger, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('shared procedural worker pool', () => {
  it('keeps one FIFO at width one even across independently held runners', async () => {
    const { runner, make, workers } = group(1);
    const other = make();
    const order: number[] = [];
    const jobs = [runner, other, runner].map((owner, index) =>
      owner.run('noise-texture-2d', plain).then(() => order.push(index))
    );
    await nextTask();
    expect(workers).toHaveLength(1);
    for (let i = 0; i < jobs.length; i++) {
      expect(workers[0]!.held).toMatchObject([{ id: i + 1 }]);
      workers[0]!.respond();
      await jobs[i];
    }
    expect(order).toEqual([0, 1, 2]);
    runner.release();
    expect(workers[0]!.terminated).toBe(false);
    other.release();
    expect(workers[0]!.terminated).toBe(true);
  });

  it('bounds active work across providers and matches out-of-order replies by worker and job', async () => {
    const { runner, make, workers } = group(2);
    const other = make();
    const recorder = new JobRecorder(() => 4);
    const submit = (owner: WorkerJobRunner, input: typeof plain) =>
      owner.run('noise-texture-2d', input, undefined, recorder.create('noise-texture-2d', input));
    const first = submit(runner, plain);
    const second = submit(other, inverted);
    const third = submit(runner, plain);
    await nextTask();
    expect(workers.map((w) => w.held)).toMatchObject([[{ id: 1 }], [{ id: 2 }]]);
    const left = workers[0]!;
    const right = workers[1]!;
    const duplicate = right.held[0];
    right.held.unshift(left.held[0]);
    right.respond();
    expect(recorder.snapshot().summary.pending).toBe(3);
    right.respond();
    expect(await second).toEqual(WORKER_JOBS['noise-texture-2d'].run(inverted));
    expect(right.held).toMatchObject([{ id: 3 }]);
    right.held.unshift(duplicate);
    right.respond();
    expect(recorder.snapshot().summary.pending).toBe(2);
    right.respond();
    expect(await third).toEqual(WORKER_JOBS['noise-texture-2d'].run(plain));
    left.respond();
    await first;
    const bytes = jobCost['noise-texture-2d'](plain).bytes;
    expect(recorder.snapshot().jobs).toMatchObject([
      { schedule: { active: 1, cold: true, bytes, inFlightBytes: bytes }, attempts: [{ workers: 1 }] },
      {
        schedule: { active: 2, cold: true, inFlightBytes: 2 * bytes },
        staleReplies: 1,
        attempts: [{ workers: 2 }],
      },
      { schedule: { active: 2, cold: false }, queueDepth: 2 },
    ]);
    expect(workers).toHaveLength(2);
    runner.dispose();
    other.dispose();
    expect(workers.every((w) => w.terminated)).toBe(true);
  });

  it('counts unresolved factories against the bound through queued and startup cancellation', async () => {
    const starts: ((worker: FakeWorker) => void)[] = [];
    const runner = new WorkerJobRunner({
      width: 2,
      createWorker: () => new Promise<FakeWorker>((resolve) => starts.push(resolve)),
    });
    const controls = Array.from({ length: 4 }, () => new AbortController());
    const jobs = controls.map((controller) => runner.run('noise-texture-2d', plain, controller.signal));
    await nextTask();
    expect(starts).toHaveLength(2);
    controls[0]!.abort();
    controls[2]!.abort();
    await Promise.all([aborted(jobs[0]!), aborted(jobs[2]!)]);
    await nextTask();
    expect(starts).toHaveLength(2);
    const late = new FakeWorker();
    starts[0]!(late);
    await nextTask();
    expect(late.terminated).toBe(true);
    expect(starts).toHaveLength(3);
    const final = new FakeWorker();
    starts[2]!(final);
    await nextTask();
    expect(final.held).toMatchObject([{ id: 4 }]);
    final.respond();
    await jobs[3];
    runner.dispose();
    await aborted(jobs[1]!);
    expect(final.terminated).toBe(true);
    const afterDispose = new FakeWorker();
    starts[1]!(afterDispose);
    await nextTask();
    expect(afterDispose.terminated).toBe(true);
    expect(final.terminated).toBe(true);
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it('terminates only the aborted slot and ignores its late reply and error after reuse', async () => {
    const { runner, make, workers } = group(2);
    const other = make();
    const a = runner.run('noise-texture-2d', plain);
    const b = other.run('noise-texture-2d', inverted);
    const c = runner.run('noise-texture-2d', plain);
    const d = other.run('noise-texture-2d', inverted);
    await nextTask();
    runner.dispose();
    await Promise.all([aborted(a), aborted(c)]);
    await nextTask();
    expect(workers.map((worker) => worker.terminated)).toEqual([true, false, false]);
    workers[0]!.fail('obsolete');
    workers[0]!.respond();
    workers[2]!.respond();
    workers[1]!.respond();
    await Promise.all([b, d]);
    expect(logger.warn).not.toHaveBeenCalled();
    other.release();
    expect(workers.every((worker) => worker.terminated)).toBe(true);
  });

  it.each(['failed start', 'duplicate factory result', 'lost worker', 'unreadable reply', 'failed send'])(
    'isolates one %s from a parallel job',
    async (failure) => {
      const healthy = new FakeWorker();
      const sick = new FakeWorker();
      if (failure === 'failed send')
        vi.spyOn(sick, 'postMessage').mockImplementation(() => {
          throw new Error('clone');
        });
      let n = 0;
      const runner = new WorkerJobRunner({
        width: 2,
        createWorker() {
          if (++n === 1) return healthy;
          if (failure === 'failed start') throw new Error('refused');
          return failure === 'duplicate factory result' ? healthy : sick;
        },
      });
      const healthyJob = runner.run('noise-texture-2d', inverted);
      const failed = runner.run('noise-texture-2d', plain);
      await nextTask();
      if (failure === 'lost worker') sick.fail('lost');
      if (failure === 'unreadable reply') sick.fail('cannot decode', 'messageerror');
      expect(await failed).toEqual(WORKER_JOBS['noise-texture-2d'].run(plain));
      expect(healthy.terminated).toBe(false);
      expect(healthy.held).toHaveLength(1);
      healthy.respond();
      expect(await healthyJob).toEqual(WORKER_JOBS['noise-texture-2d'].run(inverted));
      runner.dispose();
    }
  );

  it('keeps factory failure local to its runner and retries after explicit disposal', async () => {
    const recovered = new FakeWorker();
    const createWorker = vi.fn().mockRejectedValueOnce(new Error('transient')).mockReturnValue(recovered);
    const a = new WorkerJobRunner({ createWorker });
    const b = new WorkerJobRunner({ createWorker });
    await a.run('noise-texture-2d', plain);
    await a.run('noise-texture-2d', inverted);
    expect(createWorker).toHaveBeenCalledOnce();
    const result = b.run('noise-texture-2d', inverted);
    await nextTask();
    recovered.respond();
    await result;
    a.dispose();
    expect(recovered.terminated).toBe(false);
    b.dispose();
    expect(recovered.terminated).toBe(true);
    const fresh = new FakeWorker();
    createWorker.mockReturnValue(fresh);
    const retried = a.run('noise-texture-2d', plain);
    await nextTask();
    fresh.respond();
    await retried;
    a.dispose();
    expect(fresh.terminated).toBe(true);
  });

  it('scales a burst of expensive work but starts just one worker for small inputs', async () => {
    const { runner, workers } = group('auto');
    const small = [plain, inverted].map((input) => runner.run('noise-texture-2d', input));
    await nextTask();
    expect(workers).toHaveLength(1);
    workers[0]!.respond();
    workers[0]!.respond();
    await Promise.all(small);
    const pending = [field(1024), plain, field(1024), field(1024), field(1024)].map((input) =>
      runner.run('noise-texture-2d', input)
    );
    await nextTask();
    expect(workers.map((worker) => worker.held.length)).toEqual([1, 1, 1, 1]);
    runner.dispose();
    await Promise.all(pending.map(aborted));
  });

  it('serializes cumulative memory pressure and lets an oversized job through alone in FIFO order', async () => {
    const { runner, workers } = group(4);
    const controls = Array.from({ length: 4 }, () => new AbortController());
    const pending = [2600, 2600, 4096, 2].map((size, i) =>
      runner.run('noise-texture-2d', field(size), controls[i]!.signal)
    );
    for (let i = 0; i < pending.length; i++) {
      await nextTask();
      expect(workers.filter((w) => !w.terminated).map((w) => w.held)).toMatchObject([[{ id: i + 1 }]]);
      controls[i]!.abort();
      await aborted(pending[i]!);
    }
    runner.release();
  });
});
