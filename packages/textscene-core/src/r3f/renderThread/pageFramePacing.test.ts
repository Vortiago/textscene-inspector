import { describe, expect, it, vi } from 'vitest';
import { pacePageFrames, servePageFrames, type AnimationFrames } from './pageFramePacing.js';

/** A frame source whose frames run when the test says so. */
function manualFrames(): AnimationFrames & { run(time: number): void; pending(): number } {
  let callbacks = new Map<number, FrameRequestCallback>();
  let lastId = 0;
  return {
    requestAnimationFrame(callback) {
      callbacks.set(++lastId, callback);
      return lastId;
    },
    cancelAnimationFrame: (id) => void callbacks.delete(id),
    run(time) {
      const due = callbacks;
      callbacks = new Map();
      for (const callback of due.values()) callback(time);
    },
    pending: () => callbacks.size,
  };
}

describe('pacePageFrames', () => {
  it('asks the page for a frame and runs nothing until the page has drawn one', () => {
    const worker = manualFrames();
    const askForFrame = vi.fn();
    const paced = pacePageFrames(worker, askForFrame);
    const drawn = vi.fn();

    paced.requestAnimationFrame(drawn);
    worker.run(1);

    expect(askForFrame).toHaveBeenCalledTimes(1);
    expect(worker.pending()).toBe(0);
    expect(drawn).not.toHaveBeenCalled();
  });

  it('runs the waiting callbacks on the worker’s next frame after a page frame', () => {
    const worker = manualFrames();
    const paced = pacePageFrames(worker, () => {});
    const drawn = vi.fn();
    paced.requestAnimationFrame(drawn);

    paced.pageFrame();
    worker.run(16);

    expect(drawn).toHaveBeenCalledWith(16);
  });

  it('skips a callback another callback of the same frame cancelled', () => {
    const worker = manualFrames();
    const paced = pacePageFrames(worker, () => {});
    const cancelled = vi.fn();
    paced.requestAnimationFrame(() => paced.cancelAnimationFrame(laterId));
    const laterId = paced.requestAnimationFrame(cancelled);
    paced.pageFrame();

    worker.run(16);

    expect(cancelled).not.toHaveBeenCalled();
  });

  it('draws one frame for each page frame, however often the worker’s frames come', () => {
    const worker = manualFrames();
    const askForFrame = vi.fn();
    const paced = pacePageFrames(worker, askForFrame);
    let draws = 0;
    const loop = () => {
      draws++;
      paced.requestAnimationFrame(loop);
    };
    paced.requestAnimationFrame(loop);

    paced.pageFrame();
    for (let time = 0; time < 5; time++) worker.run(time);

    expect(draws).toBe(1);
    expect(askForFrame).toHaveBeenCalledTimes(2);
  });

  it('asks once while a page frame is on its way', () => {
    const askForFrame = vi.fn();
    const paced = pacePageFrames(manualFrames(), askForFrame);

    paced.requestAnimationFrame(() => {});
    paced.requestAnimationFrame(() => {});

    expect(askForFrame).toHaveBeenCalledTimes(1);
  });

  it('keeps a later frame’s requests for the frame after, once a callback has thrown', () => {
    const worker = manualFrames();
    const paced = pacePageFrames(worker, () => {});
    paced.requestAnimationFrame(() => {
      throw new Error('a frame failed');
    });
    paced.pageFrame();
    expect(() => worker.run(1)).toThrow('a frame failed');
    const again = vi.fn(() => paced.requestAnimationFrame(again));

    paced.requestAnimationFrame(again);
    paced.pageFrame();
    worker.run(2);

    expect(again).toHaveBeenCalledTimes(1);
  });

  it('runs no cancelled callback', () => {
    const worker = manualFrames();
    const paced = pacePageFrames(worker, () => {});
    const drawn = vi.fn();
    const id = paced.requestAnimationFrame(drawn);

    paced.cancelAnimationFrame(id);
    paced.pageFrame();
    worker.run(1);

    expect(drawn).not.toHaveBeenCalled();
  });

  it('asks for no frame while nothing waits, so an idle view keeps the page idle', () => {
    const askForFrame = vi.fn();
    const paced = pacePageFrames(manualFrames(), askForFrame);

    paced.pageFrame();

    expect(askForFrame).not.toHaveBeenCalled();
  });
});

describe('servePageFrames', () => {
  it('answers each ask with the page’s next frame, one frame for asks before it', () => {
    const page = manualFrames();
    const sendFrame = vi.fn();
    const frames = servePageFrames(page, sendFrame);

    frames.ask();
    frames.ask();
    page.run(1);

    expect(sendFrame).toHaveBeenCalledTimes(1);
  });

  it('sends no frame once stopped', () => {
    const page = manualFrames();
    const sendFrame = vi.fn();
    const frames = servePageFrames(page, sendFrame);

    frames.ask();
    frames.stop();
    page.run(1);

    expect(sendFrame).not.toHaveBeenCalled();
  });
});
