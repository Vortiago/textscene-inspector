import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import { WORKER_JOBS } from '../../packages/textscene-core/src/workers/jobs.ts';
import textureWorkReadout from '../vscode/probes/textureWorkReadout.mjs';
import { installReplyStall, installTextureWorkProbe, longTasksAfterFirstReply } from './textureWorkProbe.mjs';

function install({ stall = false } = {}) {
  const send = vi.fn();
  const stop = vi.fn();
  class NativeWorker extends EventTarget {
    postMessage(...args) {
      return send.apply(this, args);
    }
    terminate() {
      return stop.call(this);
    }
    reply(data) {
      this.dispatchEvent(new MessageEvent('message', { data }));
    }
  }
  let time = 100;
  const now = vi.fn(() => ++time);
  const context = {
    Worker: NativeWorker,
    performance: { now },
    PerformanceObserver: class {
      observe() {}
    },
    document: { addEventListener() {} },
    BroadcastChannel: class {},
  };
  runInNewContext(`(${installTextureWorkProbe})('texture-work-status')`, context);
  if (stall) runInNewContext(`(${installReplyStall})(3)`, context);
  return { Worker: context.Worker, probe: context.__textureWorkProbe, send, stop, now };
}

const success = (id, output) => ({ id, ok: true, output });
const failure = (id) => ({ id, ok: false, error: { name: 'RangeError', message: 'invalid size' } });

describe('the serialised texture worker probe in a render worker', () => {
  it('sends each count to the page, where the gate reads it', () => {
    const sent = [];
    class NativeWorker extends EventTarget {
      postMessage() {}
    }
    const context = {
      Worker: NativeWorker,
      performance: { now: () => 1 },
      PerformanceObserver: class {},
      crypto: { randomUUID: () => 'render-worker' },
      BroadcastChannel: class {
        postMessage(message) {
          sent.push(structuredClone(message));
        }
      },
    };
    runInNewContext(`(${installTextureWorkProbe})('texture-work-status')`, context);
    new context.Worker().postMessage({ id: 1, job: 'noise-texture-2d', input: {} });
    expect(sent.at(-1)).toMatchObject({ id: 'render-worker', probe: { workers: 1 } });
    expect(sent.at(-1).probe.jobs['noise-texture-2d'].sent).toBe(1);
  });
});

describe('the serialised texture worker probe', () => {
  it('covers the job registry and matches out-of-order replies by worker and id', () => {
    const { Worker, probe } = install();
    expect(Object.keys(probe.jobs).sort()).toEqual(Object.keys(WORKER_JOBS).sort());
    const first = new Worker();
    const second = new Worker();
    first.postMessage({ id: 1, job: 'noise-texture-2d', input: {} });
    first.postMessage({ id: 2, job: 'padded-atlas', input: { pixels: new Uint8Array(4) } });
    second.postMessage({ id: 1, job: 'noise-texture-3d', input: {} });
    second.postMessage({ id: 3, job: 'occluder-bvh', input: {} });
    const atlas = success(2, { data: new Uint8Array(4), width: 1, height: 1 });
    second.reply(atlas);
    expect(probe.replies).toBe(0);
    first.reply(atlas);
    first.reply(atlas);
    second.reply(success(1, { texels: new Uint8Array(8) }));
    first.reply(success(1, { levels: [] }));
    second.reply(success(3, {}));
    expect(probe.workers).toBe(2);
    expect(probe.replies).toBe(4);
    expect(probe.replyTimes).toEqual([101, 102, 103, 104]);
    for (const counts of Object.values(probe.jobs)) {
      expect(counts).toEqual({ sent: 1, sendFailures: 0, replies: 1, errorReplies: 0 });
    }
    expect(JSON.stringify(probe)).not.toMatch(/input|output|pixels|texels|levels/);
  });

  it('reports each kind separately in the VS Code frame when the noise build failed', () => {
    const { Worker, probe } = install();
    const worker = new Worker();
    worker.postMessage({ id: 1, job: 'noise-texture-2d', input: {} });
    worker.reply(failure(1));
    worker.postMessage({ id: 2, job: 'padded-atlas', input: {} });
    worker.reply(success(2, {}));
    const document = { querySelector: () => ({}) };
    const readout = runInNewContext(`(${textureWorkReadout})()`, { __textureWorkProbe: probe, document });
    expect(readout.drawsInWorker).toBe(true);
    expect(readout.probe).toMatchObject({
      workers: 1,
      replies: 1,
      jobs: {
        'noise-texture-2d': { replies: 0, errorReplies: 1 },
        'padded-atlas': { replies: 1 },
      },
    });
  });

  it('keeps failed sends, error replies and unrelated or malformed messages off the reply clock', () => {
    const { Worker, probe, send } = install();
    const worker = new Worker();
    const error = new DOMException('not cloneable', 'DataCloneError');
    send.mockImplementationOnce(() => {
      throw error;
    });
    expect(() => worker.postMessage({ id: 1, job: 'padded-atlas', input: {} })).toThrow(error);
    worker.reply(success(1, { levels: [] }));
    worker.postMessage({ id: 2, job: 'noise-texture-3d', input: {} });
    worker.reply(failure(2));
    worker.reply(failure(2));
    worker.reply(success(2, {}));
    for (const job of ['unknown', 'toString', '__proto__']) {
      worker.postMessage({ id: 3, job, input: {} });
      worker.reply(success(3, { levels: [] }));
    }
    worker.postMessage(null);
    worker.reply(null);
    worker.postMessage({ id: '4', job: 'noise-texture-2d', input: {} });
    worker.reply(success('4', { levels: [] }));
    worker.postMessage({ id: 5, job: 'noise-texture-2d', input: {} });
    worker.reply({ id: 5, output: { levels: [] } });
    worker.reply({ id: 5, ok: true });
    worker.reply({ id: 5, ok: 'true', output: { levels: [] } });
    expect(probe.jobs).toEqual({
      'noise-texture-2d': { sent: 1, sendFailures: 0, replies: 0, errorReplies: 0 },
      'noise-texture-3d': { sent: 1, sendFailures: 0, replies: 0, errorReplies: 1 },
      'occluder-bvh': { sent: 0, sendFailures: 0, replies: 0, errorReplies: 0 },
      'padded-atlas': { sent: 0, sendFailures: 1, replies: 0, errorReplies: 0 },
    });
    Object.assign(probe, {
      statusAttached: [10],
      statusDetached: [150],
      longTasks: [{ startTime: 80, duration: 60 }],
    });
    expect(probe.replies).toBe(0);
    expect(longTasksAfterFirstReply(probe, 50)).toBeNull();
    worker.reply(success(5, {}));
    expect(probe.replyTimes).toEqual([101]);
    expect(longTasksAfterFirstReply(probe, 50)).toEqual(probe.longTasks);
  });

  it('forgets outstanding ids on termination or a worker error', () => {
    const { Worker, probe, stop } = install();
    const worker = new Worker();
    worker.postMessage({ id: 1, job: 'noise-texture-3d', input: {} });
    worker.terminate();
    expect(stop.mock.contexts).toEqual([worker]);
    worker.reply(success(1, {}));
    const other = new Worker();
    other.postMessage({ id: 2, job: 'padded-atlas', input: {} });
    other.dispatchEvent(new Event('error'));
    other.reply(success(2, {}));
    expect(probe.replies).toBe(0);
    expect(probe.replyTimes).toEqual([]);
  });

  it.each(['array', 'options'])('forwards the receiver, result and transfer %s without copying', (form) => {
    const { Worker, send } = install();
    const worker = new Worker();
    const input = new Uint8Array([1, 2, 3]);
    const message = { id: 1, job: 'padded-atlas', input };
    const transfer = [input.buffer];
    const second = form === 'array' ? transfer : { transfer };
    send.mockImplementation((data, options) =>
      structuredClone(data, Array.isArray(options) ? { transfer: options } : options)
    );
    const result = worker.postMessage(message, second);
    expect(send.mock.contexts).toEqual([worker]);
    expect(send.mock.calls[0][0]).toBe(message);
    expect(send.mock.calls[0][1]).toBe(second);
    expect(result.input).toEqual(new Uint8Array([1, 2, 3]));
    expect(input.byteLength).toBe(0);
  });

  it('leaves getters on unrelated messages to the native send', () => {
    const { Worker, send } = install();
    const worker = new Worker();
    const get = vi.fn(() => 'unrelated');
    const message = Object.defineProperty({ id: 1 }, 'job', { get, enumerable: true });
    send.mockImplementation((data) => structuredClone(data));
    expect(worker.postMessage(message)).toEqual({ id: 1, job: 'unrelated' });
    expect(get).toHaveBeenCalledOnce();
  });

  it('stalls only the first successful reply task, also for a padded atlas', () => {
    const { Worker, probe, now } = install({ stall: true });
    const worker = new Worker();
    worker.reply(success(0, { levels: [] }));
    worker.postMessage({ id: 1, job: 'noise-texture-2d', input: {} });
    worker.reply(failure(1));
    expect(now).not.toHaveBeenCalled();
    worker.postMessage({ id: 2, job: 'padded-atlas', input: {} });
    worker.reply(success(2, {}));
    expect(probe.replyTimes).toEqual([101]);
    expect(now.mock.calls.length).toBeGreaterThan(1);
    now.mockClear();
    worker.postMessage({ id: 3, job: 'noise-texture-2d', input: {} });
    worker.reply(success(3, { levels: [] }));
    expect(now).toHaveBeenCalledOnce();
  });
});
