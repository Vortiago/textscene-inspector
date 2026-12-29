// @vitest-environment node
import { resolve } from 'node:path';
import { Worker } from 'node:worker_threads';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as logger from '@textscene/utils/logger';
import { JobRecorder } from '../../r3f/frameProfile/jobRecorder';
import { NOISE_PIXEL_CASES } from '../../resources/textures/noisetexture2d/pixelCases.testkit';
import { decodeNoiseTexture3D } from '../../resources/textures/noisetexture3d/decode';
import { WORKER_JOBS, type WorkerJobName, type WorkerJobOutput } from '../jobs';
import { jobBuffers } from '../jobBuffers';
import { WorkerJobRunner, type CreateJobWorker } from '../WorkerJobRunner';
import { buildWorkerSource } from './buildWorkerSource.mjs';

const field = NOISE_PIXEL_CASES.find((input) => input.tex.asNormalMap && input.colorRamp)!;
const volume = {
  tex: decodeNoiseTexture3D({ width: '11', height: '7', depth: '5', seamless: 'true', invert: 'true' }),
  noise: field.noise,
  colorRamp: field.colorRamp,
};
const backing = Uint16Array.from({ length: 42 }, (_, i) => 1000 + i * 19);
const origin = { x: 0, y: 0 };
const atlas = {
  pixels: { width: 3, height: 3, data: backing.subarray(2, 38) },
  layout: {
    margins: origin,
    separation: origin,
    textureRegionSize: { x: 3, y: 3 },
    textureSize: { width: 3, height: 3 },
    tiles: new Map([['0:0', { sizeInAtlas: { x: 1, y: 1 } }]]),
  },
};

let source: string;
const stopped: Promise<number>[] = [];

beforeAll(async () => {
  const workingDir = resolve(import.meta.dirname, '../../..');
  source = (await buildWorkerSource({ workingDir, minify: true })).text;
});
beforeEach(() => {
  vi.stubGlobal('navigator', { hardwareConcurrency: 8 });
});
afterEach(async () => {
  await Promise.all(stopped.splice(0));
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function factory(failAfterSend = false): CreateJobWorker {
  return () => {
    const worker = new Worker(
      `
      const { parentPort, workerData } = require('node:worker_threads');
      const self = {
        addEventListener(type, listener) {
          parentPort.on(type, (data) => {
            if (workerData) throw new Error('lost after send');
            listener({ data });
          });
        },
        postMessage(reply, transfer) {
          parentPort.postMessage(reply, transfer);
        },
      };
      ${source}
    `,
      { eval: true, workerData: failAfterSend }
    );
    return {
      addEventListener(type, listener) {
        if (type === 'message') worker.on(type, (data) => listener({ data }));
        else worker.on(type, (error) => listener({ message: String(error) }));
      },
      postMessage: (message) => worker.postMessage(message),
      terminate() {
        stopped.push(worker.terminate());
      },
    };
  };
}

function bytes<Name extends WorkerJobName>(name: Name, result: WorkerJobOutput<Name>) {
  return jobBuffers[name].output(result as never).map((buffer) => new Uint8Array(buffer));
}

describe('shipped job worker through real message ports', () => {
  it.each([1, 4, 'fallback'] as const)('reproduces each job byte for byte at width %s', async (width) => {
    const runner = new WorkerJobRunner(width === 'fallback' ? {} : { createWorker: factory(), width });
    const recorder = new JobRecorder(() => 1);
    const original = backing.slice();
    try {
      const requests = [
        runner.run('noise-texture-2d', field, undefined, recorder.create('noise-texture-2d', field)),
        runner.run('noise-texture-3d', volume, undefined, recorder.create('noise-texture-3d', volume)),
        runner.run('padded-atlas', atlas, undefined, recorder.create('padded-atlas', atlas)),
        runner.run('padded-atlas', atlas, undefined, recorder.create('padded-atlas', atlas)),
      ] as const;
      const [image, fog, first, second] = await Promise.all(requests);
      expect(bytes('noise-texture-2d', image)).toEqual(
        bytes('noise-texture-2d', WORKER_JOBS['noise-texture-2d'].run(field))
      );
      expect(bytes('noise-texture-3d', fog)).toEqual(
        bytes('noise-texture-3d', WORKER_JOBS['noise-texture-3d'].run(volume))
      );
      const expected = bytes('padded-atlas', WORKER_JOBS['padded-atlas'].run(atlas));
      expect(bytes('padded-atlas', first)).toEqual(expected);
      expect(bytes('padded-atlas', second)).toEqual(expected);
      expect(backing).toEqual(original);
      const local = width === 'fallback';
      const { jobs } = recorder.snapshot();
      expect(jobs.map((job) => job.schedule?.active)).toEqual(width === 4 ? [1, 2, 3, 4] : [1, 1, 1, 1]);
      for (const job of jobs) {
        expect(job.attempts).toMatchObject([
          {
            outcome: 'success',
            path: local ? 'in-thread' : 'worker',
            copiedInputBytes: !local && job.kind === 'padded-atlas' ? original.byteLength : 0,
            transferredInputBytes: 0,
            copiedOutputBytes: 0,
            transferredOutputBytes: local ? 0 : job.outputBytes,
          },
        ]);
      }
    } finally {
      runner.dispose();
    }
  });

  it('preserves a borrowed view for local retry when a worker exits after accepting the input', async () => {
    vi.spyOn(logger, 'warn').mockImplementation(() => {});
    const runner = new WorkerJobRunner({ createWorker: factory(true) });
    const recorder = new JobRecorder(() => 1);
    const trace = recorder.create('padded-atlas', atlas)!;
    const expected = WORKER_JOBS['padded-atlas'].run(atlas);
    const original = backing.slice();
    try {
      expect(await runner.run('padded-atlas', atlas, undefined, trace)).toEqual(expected);
      expect(backing).toEqual(original);
      expect(trace.record.attempts).toMatchObject([
        {
          path: 'worker',
          postedMs: expect.any(Number),
          outcome: 'worker-error',
          copiedInputBytes: original.byteLength,
        },
        { path: 'in-thread', outcome: 'success', copiedInputBytes: 0, workers: 0 },
      ]);
    } finally {
      runner.dispose();
    }
  });

  it('propagates a real registry error and keeps the slot available', async () => {
    const start = vi.fn(factory());
    const runner = new WorkerJobRunner({ createWorker: start, width: 1 });
    try {
      const broken = { ...atlas, layout: { ...atlas.layout, tiles: null as never } };
      await expect(runner.run('padded-atlas', broken)).rejects.toMatchObject({ name: 'TypeError' });
      const result = await runner.run('padded-atlas', atlas);
      expect(bytes('padded-atlas', result)).toEqual(
        bytes('padded-atlas', WORKER_JOBS['padded-atlas'].run(atlas))
      );
      expect(start).toHaveBeenCalledOnce();
    } finally {
      runner.dispose();
    }
  });
});
