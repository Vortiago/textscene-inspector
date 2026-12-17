import { MessageChannel } from 'node:worker_threads';
import { afterEach } from 'vitest';
import { createPortChannel, type PortChannel } from './portChannel';
import type { MessageCounter } from './messageCounter';

const opened: PortChannel[] = [];
afterEach(() => opened.splice(0).forEach((channel) => channel.close()));

/** A counter for a test that counts nothing. */
export const NO_COUNT: MessageCounter = { sent: () => {}, handled: () => {} };

/** Two ends of one channel, the page's and the worker's, closed after each test. */
export function channelPair(counters: { page?: MessageCounter; worker?: MessageCounter } = {}): {
  page: PortChannel;
  worker: PortChannel;
} {
  const { port1, port2 } = new MessageChannel();
  // Node's ports are event targets of the shape a browser port has.
  const page = createPortChannel(port1 as unknown as MessagePort, counters.page ?? NO_COUNT);
  const worker = createPortChannel(port2 as unknown as MessagePort, counters.worker ?? NO_COUNT);
  opened.push(page, worker);
  return { page, worker };
}
