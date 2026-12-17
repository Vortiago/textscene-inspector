import { fromJobError, toJobError } from '../../workers/protocol.js';
import type { MessageCounter } from './messageCounter.js';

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
  /** Stops listening, and rejects each request still waiting or made later. A later event goes nowhere. */
  close(): void;
}

/** `counter` sees every message, so no change the worker draws can cross uncounted. */
export function createPortChannel(endpoint: MessageEndpoint, counter: MessageCounter): PortChannel {
  const handlers = new Map<string, { handler: Handler; transferOf?: (value: unknown) => Transferable[] }>();
  const listeners = new Map<string, Handler>();
  /** Written only by `close`: a terminated worker answers nothing. */
  let isClosed = false;
  const waiting = new Map<
    number,
    { method: string; resolve(value: unknown): void; reject(error: Error): void }
  >();
  let lastId = 0;

  async function answer({ id, method, args }: { id: number; method: string; args: unknown[] }) {
    const reply = await replyTo(method, args);
    counter.handled(method);
    try {
      endpoint.postMessage({ kind: 'reply', id, ...reply.message }, reply.transfer);
    } catch (error) {
      const unposted = new Error(`expected an answer to "${method}" that can be posted: ${String(error)}`);
      endpoint.postMessage({ kind: 'reply', id, ok: false, error: toJobError(unposted) }, []);
    }
  }

  async function replyTo(method: string, args: unknown[]) {
    const served = handlers.get(method);
    try {
      if (!served) throw new Error(`expected a handler for "${method}", got none`);
      const value = await served.handler(...args);
      return { message: { ok: true, value } as const, transfer: served.transferOf?.(value) ?? [] };
    } catch (error) {
      return { message: { ok: false, error: toJobError(error) } as const, transfer: [] };
    }
  }

  function hear({ name, payload }: Extract<Message, { kind: 'event' }>): void {
    try {
      listeners.get(name)?.(payload);
    } finally {
      counter.handled(name);
    }
  }

  function receive({ data }: MessageEvent): void {
    const message = data as Message;
    if (message.kind === 'request') void answer(message);
    else if (message.kind === 'event') hear(message);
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
      if (isClosed)
        return Promise.reject(new Error(`expected an open channel for "${method}", got a closed one`));
      counter.sent(method);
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
      if (isClosed) return;
      counter.sent(name);
      endpoint.postMessage({ kind: 'event', name, payload }, transfer);
    },
    on(name, listener) {
      listeners.set(name, listener);
    },
    close() {
      isClosed = true;
      endpoint.removeEventListener('message', receive);
      for (const { method, reject } of waiting.values())
        reject(new Error(`expected an answer to "${method}" before the channel closed`));
      waiting.clear();
    },
  };
}
