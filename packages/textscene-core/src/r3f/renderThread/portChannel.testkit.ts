import { MessageChannel } from 'node:worker_threads';
import { afterEach } from 'vitest';
import {
  createPortChannel,
  type LooseProtocol,
  type PageChannel,
  type Protocol,
  type WorkerChannel,
} from './portChannel';
import type { MessageCounter } from './messageCounter';

const opened: { close(): void }[] = [];
afterEach(() => opened.splice(0).forEach((channel) => channel.close()));

/** A counter for a test that counts nothing. */
export const NO_COUNT: MessageCounter = { sent: () => {}, handled: () => {} };

/** Two ends of one channel, the page's and the worker's, closed after each test. */
export function channelPair<P extends Protocol = LooseProtocol>(
  counters: { page?: MessageCounter; worker?: MessageCounter } = {}
): {
  page: PageChannel<P>;
  worker: WorkerChannel<P>;
} {
  const { port1, port2 } = new MessageChannel();
  // Node's ports are event targets of the shape a browser port has.
  const page = createPortChannel<P['page'], P['worker']>(
    port1 as unknown as MessagePort,
    counters.page ?? NO_COUNT
  );
  const worker = createPortChannel<P['worker'], P['page']>(
    port2 as unknown as MessagePort,
    counters.worker ?? NO_COUNT
  );
  opened.push(page, worker);
  return { page, worker };
}
