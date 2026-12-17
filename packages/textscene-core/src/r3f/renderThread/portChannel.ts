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

/** What one thread posts: its events, a payload by name, and the requests it serves, by method. */
export interface ThreadMessages {
  events: object;
  serves: object;
}

/** A protocol over a render channel: what the page posts and what the worker posts. */
export interface Protocol {
  page: ThreadMessages;
  worker: ThreadMessages;
}

/** Any name and payload, for a channel whose callers type each message themselves. */
export interface LooseProtocol {
  page: LooseMessages;
  worker: LooseMessages;
}

interface LooseMessages {
  events: Record<string, unknown>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- a test's handler types its own arguments.
  serves: Record<string, (...args: any[]) => unknown>;
}

type TransferOf = (value: unknown) => Transferable[];

type Served<M> = M extends (...args: infer A) => infer R ? { args: A; result: Awaited<R> } : never;

// The untyped message meets each handler here, which the protocol typed at the call.
type Handler = (...args: unknown[]) => unknown;

export interface PortChannel<Here extends ThreadMessages, There extends ThreadMessages> {
  /** Rejects with the far handler's error, or once the channel closes. */
  request<M extends keyof There['serves'] & string>(
    method: M,
    args: Served<There['serves'][M]>['args'],
    transfer?: Transferable[]
  ): Promise<Served<There['serves'][M]>['result']>;
  /** One handler per method. A handler may answer with a promise. */
  serve<M extends keyof Here['serves'] & string>(
    method: M,
    handler: Here['serves'][M],
    transferOf?: (value: Served<Here['serves'][M]>['result']) => Transferable[]
  ): void;
  send<N extends keyof Here['events'] & string>(
    name: N,
    payload: Here['events'][N],
    transfer?: Transferable[]
  ): void;
  /** One listener per event name: a second throws until the first stops. */
  on<N extends keyof There['events'] & string>(
    name: N,
    listener: (payload: There['events'][N]) => void
  ): () => void;
  /** Stops listening, and rejects each request still waiting or made later. A later event goes nowhere. */
  close(): void;
}

/** The page's end of a channel that carries `P`. */
export type PageChannel<P extends Protocol> = PortChannel<P['page'], P['worker']>;

/** The worker's end of a channel that carries `P`. */
export type WorkerChannel<P extends Protocol> = PortChannel<P['worker'], P['page']>;

/** `counter` sees every message, so no change the worker draws can cross uncounted. */
export function createPortChannel<Here extends ThreadMessages, There extends ThreadMessages>(
  endpoint: MessageEndpoint,
  counter: MessageCounter
): PortChannel<Here, There> {
  const handlers = new Map<string, { handler: Handler; transferOf?: TransferOf }>();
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
    request(method, args, transfer = []) {
      if (isClosed)
        return Promise.reject(new Error(`expected an open channel for "${method}", got a closed one`));
      counter.sent(method);
      const id = ++lastId;
      return new Promise((resolve, reject) => {
        waiting.set(id, { method, resolve: resolve as (value: unknown) => void, reject });
        endpoint.postMessage({ kind: 'request', id, method, args }, transfer);
      });
    },
    serve(method, handler, transferOf) {
      handlers.set(method, { handler: handler as Handler, transferOf: transferOf as TransferOf });
    },
    send(name, payload, transfer = []) {
      if (isClosed) return;
      counter.sent(name);
      endpoint.postMessage({ kind: 'event', name, payload }, transfer);
    },
    on(name, listener) {
      if (listeners.has(name)) throw new Error(`expected one listener for "${name}", got a second`);
      listeners.set(name, listener as Handler);
      return () => {
        if (listeners.get(name) === listener) listeners.delete(name);
      };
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
