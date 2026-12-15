import { describe, expect, it } from 'vitest';
import { channelPair } from './portChannel.testkit';

function pair() {
  const { page: near, worker: far } = channelPair();
  return { near, far };
}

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
