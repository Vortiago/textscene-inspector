import { MessageChannel } from 'node:worker_threads';
import { afterEach, describe, expect, it } from 'vitest';
import { createPortChannel, type PortChannel } from './portChannel';

const opened: PortChannel[] = [];
function pair() {
  const { port1, port2 } = new MessageChannel();
  // Node's ports are event targets of the shape a browser port has.
  const near = createPortChannel(port1 as unknown as MessagePort);
  const far = createPortChannel(port2 as unknown as MessagePort);
  opened.push(near, far);
  return { near, far };
}
afterEach(() => opened.splice(0).forEach((channel) => channel.close()));

describe('createPortChannel', () => {
  it('answers a request with what the far side serves', async () => {
    const { near, far } = pair();
    far.serve('add', (a: number, b: number) => a + b);
    expect(await near.request('add', [2, 3])).toBe(5);
  });

  it('rejects a request with the error the far side threw', async () => {
    const { near, far } = pair();
    far.serve('fail', () => {
      throw new RangeError('expected a size, got -1');
    });
    await expect(near.request('fail', [])).rejects.toThrow(RangeError);
  });

  it('rejects a request no handler serves, naming the method', async () => {
    const { near } = pair();
    await expect(near.request('missing', [])).rejects.toThrow('expected a handler for "missing", got none');
  });

  it('delivers events in the order they were sent', async () => {
    const { near, far } = pair();
    const heard: number[] = [];
    const done = new Promise<void>((resolve) =>
      far.on('tick', (n: number) => {
        heard.push(n);
        if (n === 3) resolve();
      })
    );
    [1, 2, 3].forEach((n) => near.send('tick', n));
    await done;
    expect(heard).toEqual([1, 2, 3]);
  });

  it('rejects each pending request once the channel closes', async () => {
    const { near, far } = pair();
    far.serve('never', () => new Promise(() => {}));
    const answer = near.request('never', []);
    near.close();
    await expect(answer).rejects.toThrow('expected an answer to "never" before the channel closed');
  });
});
