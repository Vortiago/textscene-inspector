// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWorkerScript } from './renderWorker';

const canvasPrototype = HTMLCanvasElement.prototype as { transferControlToOffscreen?: () => unknown };
const transfer = Object.getOwnPropertyDescriptor(canvasPrototype, 'transferControlToOffscreen');

class FakeWorker extends EventTarget {
  static started: FakeWorker[] = [];
  readonly posted: unknown[] = [];
  isTerminated = false;
  constructor(
    readonly url: string,
    readonly options: WorkerOptions
  ) {
    super();
    FakeWorker.started.push(this);
  }
  postMessage(message: unknown): void {
    this.posted.push(message);
  }
  terminate(): void {
    this.isTerminated = true;
  }
}

const SCRIPT = new TextEncoder().encode('serveRenderWorker();');

beforeEach(() => {
  canvasPrototype.transferControlToOffscreen = () => ({});
  FakeWorker.started = [];
  vi.stubGlobal('Worker', FakeWorker);
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:script');
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
});

afterEach(() => {
  if (transfer) Object.defineProperty(canvasPrototype, 'transferControlToOffscreen', transfer);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('renderWorkerScript', () => {
  it('answers no worker where a canvas cannot transfer', () => {
    delete canvasPrototype.transferControlToOffscreen;

    expect(renderWorkerScript().start).toBeNull();
  });

  it('runs the host’s bytes as a module worker from a blob, and revokes the blob URL', async () => {
    const script = renderWorkerScript();
    script.supply(SCRIPT);

    script.start!();

    expect(FakeWorker.started.map(({ url, options }) => ({ url, options }))).toEqual([
      { url: 'blob:script', options: { type: 'module' } },
    ]);
    const blob = vi.mocked(URL.createObjectURL).mock.calls[0]![0] as Blob;
    expect(await blob.text()).toBe('serveRenderWorker();');
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:script');
  });

  it('hands a worker started before the bytes the page’s messages and listeners, in order', () => {
    const script = renderWorkerScript();
    const handle = script.start!();
    const heard: unknown[] = [];
    handle.addEventListener('message', (event) => heard.push(event.data));
    handle.postMessage('environment', []);
    handle.postMessage('mount', []);

    script.supply(SCRIPT);
    FakeWorker.started[0]!.dispatchEvent(new MessageEvent('message', { data: 'status' }));

    expect(FakeWorker.started[0]!.posted).toEqual(['environment', 'mount']);
    expect(heard).toEqual(['status']);
  });

  it('reports an error when the host has no bytes, so the page draws the view itself', () => {
    const script = renderWorkerScript();
    const handle = script.start!();
    const errors: string[] = [];
    handle.addEventListener('error', (event) => errors.push(event.message));

    script.supply(null);

    expect(errors).toEqual(['the host sent no render worker script']);
    expect(FakeWorker.started).toEqual([]);
  });

  it('reports an error for each waiting worker the browser refuses to start', () => {
    vi.stubGlobal(
      'Worker',
      class {
        constructor() {
          throw new DOMException('refused by the CSP', 'SecurityError');
        }
      }
    );
    const script = renderWorkerScript();
    const errors: string[] = [];
    for (const handle of [script.start!(), script.start!()])
      handle.addEventListener('error', (event) => errors.push(event.message));

    script.supply(SCRIPT);

    expect(errors).toEqual([
      'the render worker did not start: SecurityError: refused by the CSP',
      'the render worker did not start: SecurityError: refused by the CSP',
    ]);
  });

  it('reports a failure that came before the page listened, once it listens', () => {
    const script = renderWorkerScript();
    script.supply(null);
    const handle = script.start!();
    const errors: string[] = [];

    handle.addEventListener('error', (event) => errors.push(event.message));

    expect(errors).toEqual(['the host sent no render worker script']);
  });

  it('starts no worker for a handle the page terminated before the bytes arrived', () => {
    const script = renderWorkerScript();
    script.start!().terminate();

    script.supply(SCRIPT);

    expect(FakeWorker.started).toEqual([]);
  });
});
