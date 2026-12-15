import { describe, expect, it } from 'vitest';
import { createRenderThread, type RenderWorkerHandle } from './renderThread';
import { pageEnvironment } from '../../utils/pageEnvironment';

function recordingWorker(): RenderWorkerHandle & { posted: unknown[] } {
  const posted: unknown[] = [];
  return {
    posted,
    postMessage: (message) => posted.push(message),
    addEventListener: () => {},
    removeEventListener: () => {},
    terminate: () => {},
  };
}

describe('createRenderThread', () => {
  it('sends the worker the page’s environment before anything else', () => {
    const worker = recordingWorker();

    createRenderThread(worker);

    expect(worker.posted[0]).toEqual({ kind: 'event', name: 'environment', payload: pageEnvironment() });
  });

  it('asks the worker’s 2D world where a node stands, by its live path', () => {
    const worker = recordingWorker();
    const thread = createRenderThread(worker);

    void thread.reads2D.rectOf('Main/Sprite');

    expect(worker.posted.at(-1)).toMatchObject({
      kind: 'request',
      method: 'rectOf2D',
      args: ['Main/Sprite'],
    });
  });

  it('sends the worker each view the page’s 2D chrome moves to', () => {
    const worker = recordingWorker();
    const thread = createRenderThread(worker);

    thread.showView2D({ pan: { x: 3, y: 4 }, zoom: 2 });

    expect(worker.posted.at(-1)).toEqual({
      kind: 'event',
      name: 'view2D',
      payload: { pan: { x: 3, y: 4 }, zoom: 2 },
    });
  });
});
