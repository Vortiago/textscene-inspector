/**
 * Requests and events over one message port, as the page and its render worker talk. A request
 * carries an id the asking side chooses, and its reply echoes it, so answers may arrive in any order.
 */

import { fromJobError, toJobError } from '../../workers/protocol.js';

/** The part of a `MessagePort`, a `Worker` and a worker's global scope the channel uses. */
export interface MessageEndpoint {
  postMessage(message: unknown, transfer: Transferable[]): void;
  addEventListener(type: 'message', listener: (event: MessageEvent) => void): void;
  removeEventListener(type: 'message', listener: (event: MessageEvent) => void): void;
  /** A `MessagePort` delivers nothing until started. A worker has none. */
  start?(): void;
}

type Message =
  | { kind: 'request'; id: number; method: string; args: unknown[] }
  | { kind: 'reply'; id: number; ok: true; value: unknown }
  | { kind: 'reply'; id: number; ok: false; error: ReturnType<typeof toJobError> }
  | { kind: 'event'; name: string; payload: unknown };

// Each handler meets the untyped message here, so the channel types its arguments as the caller does.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Handler = (...args: any[]) => unknown;

export interface PortChannel {
  /** Rejects with the far handler's error, or once the channel closes. */
  request<T = unknown>(method: string, args: unknown[], transfer?: Transferable[]): Promise<T>;
  /** One handler per method. A handler may answer with a promise. */
  serve(method: string, handler: Handler, transferOf?: (value: unknown) => Transferable[]): void;
  send(name: string, payload: unknown, transfer?: Transferable[]): void;
  /** One listener per event name. */
  on(name: string, listener: Handler): void;
  /** Stops listening and rejects each request still waiting. */
  close(): void;
}

export function createPortChannel(endpoint: MessageEndpoint): PortChannel {
  const handlers = new Map<string, { handler: Handler; transferOf?: (value: unknown) => Transferable[] }>();
  const listeners = new Map<string, Handler>();
  const waiting = new Map<
    number,
    { method: string; resolve(value: unknown): void; reject(error: Error): void }
  >();
  let lastId = 0;

  async function answer({ id, method, args }: { id: number; method: string; args: unknown[] }) {
    const served = handlers.get(method);
    try {
      if (!served) throw new Error(`expected a handler for "${method}", got none`);
      const value = await served.handler(...args);
      endpoint.postMessage({ kind: 'reply', id, ok: true, value }, served.transferOf?.(value) ?? []);
    } catch (error) {
      endpoint.postMessage({ kind: 'reply', id, ok: false, error: toJobError(error) }, []);
    }
  }

  function receive({ data }: MessageEvent): void {
    const message = data as Message;
    if (message.kind === 'request') void answer(message);
    else if (message.kind === 'event') listeners.get(message.name)?.(message.payload);
    else settle(message);
  }

  function settle(reply: Extract<Message, { kind: 'reply' }>): void {
    const request = waiting.get(reply.id);
    if (!request) return;
    waiting.delete(reply.id);
    if (reply.ok) request.resolve(reply.value);
    else request.reject(fromJobError(reply.error));
  }

  endpoint.addEventListener('message', receive);
  endpoint.start?.();

  return {
    request<T>(method: string, args: unknown[], transfer: Transferable[] = []) {
      const id = ++lastId;
      return new Promise<T>((resolve, reject) => {
        waiting.set(id, { method, resolve: resolve as (value: unknown) => void, reject });
        endpoint.postMessage({ kind: 'request', id, method, args }, transfer);
      });
    },
    serve(method, handler, transferOf) {
      handlers.set(method, { handler, transferOf });
    },
    send(name, payload, transfer = []) {
      endpoint.postMessage({ kind: 'event', name, payload }, transfer);
    },
    on(name, listener) {
      listeners.set(name, listener);
    },
    close() {
      endpoint.removeEventListener('message', receive);
      for (const { method, reject } of waiting.values())
        reject(new Error(`expected an answer to "${method}" before the channel closed`));
      waiting.clear();
    },
  };
}
