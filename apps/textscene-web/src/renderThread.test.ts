import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startRenderWorker } from './renderThread';

class FakeWorker extends EventTarget {
  static started: FakeWorker[] = [];
  isTerminated = false;
  constructor() {
    super();
    FakeWorker.started.push(this);
  }
  terminate() {
    this.isTerminated = true;
  }
}

describe('startRenderWorker', () => {
  beforeEach(() => {
    FakeWorker.started = [];
    vi.stubGlobal('Worker', FakeWorker);
    HTMLCanvasElement.prototype.transferControlToOffscreen = vi.fn();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    delete (HTMLCanvasElement.prototype as Partial<HTMLCanvasElement>).transferControlToOffscreen;
  });

  it('starts the first worker at once, so it loads while the page does', () => {
    startRenderWorker('');
    expect(FakeWorker.started).toHaveLength(1);
  });

  it('hands the started worker to the first view, and a new one to the next', () => {
    const startWorker = startRenderWorker('')!;
    expect(startWorker()).toBe(FakeWorker.started[0]);
    expect(startWorker()).toBe(FakeWorker.started[1]);
  });

  it('hands a new worker to the view when the early one failed before the view listened', () => {
    const startWorker = startRenderWorker('')!;
    const [early] = FakeWorker.started as [FakeWorker];
    early.dispatchEvent(new Event('error'));

    expect(startWorker()).toBe(FakeWorker.started[1]);
    expect(early.isTerminated).toBe(true);
  });

  it('leaves a worker the browser refuses at once to the view, which then draws on the page', () => {
    vi.stubGlobal(
      'Worker',
      class {
        constructor() {
          throw new DOMException('refused', 'SecurityError');
        }
      }
    );

    const startWorker = startRenderWorker('')!;

    expect(() => startWorker()).toThrow('refused');
  });

  it('starts none where the page draws the view itself', () => {
    expect(startRenderWorker('?renderThread=page')).toBeNull();
    expect(FakeWorker.started).toHaveLength(0);
  });
});
