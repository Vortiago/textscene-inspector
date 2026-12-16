import type { RenderWorkerHandle } from '@textscene/renderer';

// Both event types reach a listener through the worker's EventTarget, typed per call by the handle.
type Listener = (event: MessageEvent & ErrorEvent) => void;

// The CSP admits a `blob:` worker only, and VS Code's service worker serves no worker's request (ADR-0122).
export interface RenderWorkerScript {
  supply(bytes: Uint8Array | null): void;
  /** Null where a canvas cannot transfer. A worker started before the bytes arrive waits for them. */
  readonly start: (() => RenderWorkerHandle) | null;
}

export function renderWorkerScript(): RenderWorkerScript {
  let script: Blob | null | undefined;
  const waiting = new Set<WaitingWorker>();
  return {
    supply(bytes) {
      if (script !== undefined) return;
      script = bytes && new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'text/javascript' });
      for (const worker of waiting) worker.run(script);
      waiting.clear();
    },
    start: canTransferCanvas()
      ? () => {
          const worker = new WaitingWorker((done) => waiting.delete(done));
          if (script !== undefined) worker.run(script);
          else waiting.add(worker);
          return worker;
        }
      : null,
  };
}

function canTransferCanvas(): boolean {
  return 'transferControlToOffscreen' in HTMLCanvasElement.prototype;
}

/** Holds the page's messages and listeners until the script arrives, then hands them on in order. */
class WaitingWorker implements RenderWorkerHandle {
  private worker: Worker | null = null;
  private isTerminated = false;
  private readonly held: { message: unknown; transfer: Transferable[] }[] = [];
  private readonly listeners: { type: string; listener: Listener }[] = [];
  private readonly errors = new EventTarget();
  /** Kept for a listener that arrives later: a cached script fails the worker inside `start()`. */
  private failure: ErrorEvent | null = null;

  constructor(private readonly forget: (worker: WaitingWorker) => void) {}

  run(script: Blob | null): void {
    if (this.isTerminated) return;
    if (!script) {
      this.fail('the host sent no render worker script');
      return;
    }
    const url = URL.createObjectURL(script);
    try {
      this.worker = new Worker(url, { type: 'module' });
    } catch (error) {
      this.fail(`the render worker did not start: ${String(error)}`);
      return;
    } finally {
      // The constructor holds the blob it resolved, so the URL can go at once.
      URL.revokeObjectURL(url);
    }
    for (const { type, listener } of this.listeners)
      this.worker.addEventListener(type, listener as EventListener);
    for (const { message, transfer } of this.held.splice(0)) this.worker.postMessage(message, transfer);
  }

  /** An error event, as a worker's own failure gives, so the page draws the view itself. */
  private fail(message: string): void {
    this.failure = new ErrorEvent('error', { message });
    this.errors.dispatchEvent(this.failure);
  }

  postMessage(message: unknown, transfer: Transferable[]): void {
    if (this.worker) this.worker.postMessage(message, transfer);
    else this.held.push({ message, transfer });
  }

  addEventListener(type: 'message' | 'error', listener: Listener): void {
    this.listeners.push({ type, listener });
    this.worker?.addEventListener(type, listener as EventListener);
    if (type !== 'error') return;
    this.errors.addEventListener(type, listener as EventListener);
    if (this.failure) listener(this.failure as MessageEvent & ErrorEvent);
  }

  removeEventListener(type: 'message', listener: Listener): void {
    const index = this.listeners.findIndex((entry) => entry.type === type && entry.listener === listener);
    if (index >= 0) this.listeners.splice(index, 1);
    this.worker?.removeEventListener(type, listener as EventListener);
  }

  terminate(): void {
    this.isTerminated = true;
    this.held.length = 0;
    this.forget(this);
    this.worker?.terminate();
  }
}
