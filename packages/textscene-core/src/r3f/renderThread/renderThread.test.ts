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
});
