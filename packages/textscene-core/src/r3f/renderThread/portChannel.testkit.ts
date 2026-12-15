import { MessageChannel } from 'node:worker_threads';
import { afterEach } from 'vitest';
import { createPortChannel, type PortChannel } from './portChannel';

const opened: PortChannel[] = [];
afterEach(() => opened.splice(0).forEach((channel) => channel.close()));

/** Two ends of one channel, the page's and the worker's, closed after each test. */
export function channelPair(): { page: PortChannel; worker: PortChannel } {
  const { port1, port2 } = new MessageChannel();
  // Node's ports are event targets of the shape a browser port has.
  const page = createPortChannel(port1 as unknown as MessagePort);
  const worker = createPortChannel(port2 as unknown as MessagePort);
  opened.push(page, worker);
  return { page, worker };
}
