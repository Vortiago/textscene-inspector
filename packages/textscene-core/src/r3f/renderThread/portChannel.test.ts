import { describe, expect, it, vi } from 'vitest';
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

  it('rejects a request whose answer cannot be posted, naming the method', async () => {
    const { near, far } = pair();
    far.serve('uncloneable', () => ({ draw: () => {} }));
    await expect(near.request('uncloneable', [])).rejects.toThrow('"uncloneable"');
  });

  it('rejects each pending request once the channel closes', async () => {
    const { near, far } = pair();
    far.serve('never', () => new Promise(() => {}));
    const answer = near.request('never', []);
    near.close();
    await expect(answer).rejects.toThrow('expected an answer to "never" before the channel closed');
  });

  it('rejects a request made after the channel closed, and posts nothing', async () => {
    const { near, far } = pair();
    const served = vi.fn();
    far.serve('read', served);
    near.close();

    await expect(near.request('read', [])).rejects.toThrow(
      'expected an open channel for "read", got a closed one'
    );
    near.send('event', null);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(served).not.toHaveBeenCalled();
  });
});

describe('the counter of a port channel', () => {
  /** A pair whose counters log each count, in the order the two sides make them. */
  function countedPair() {
    const log: string[] = [];
    const counter = (side: string) => ({
      sent: (name: string) => void log.push(`${side} sent ${name}`),
      handled: (name: string) => void log.push(`${side} handled ${name}`),
    });
    const { page: near, worker: far } = channelPair({ page: counter('near'), worker: counter('far') });
    return { near, far, log };
  }

  it('counts an event on both sides, after the far listener ran', async () => {
    const { near, far, log } = countedPair();
    far.on('tick', () => void log.push('far heard tick'));

    near.send('tick', null);

    await vi.waitFor(() => expect(log).toEqual(['near sent tick', 'far heard tick', 'far handled tick']));
  });

  it('counts an event no far listener hears, so the two counts still meet', async () => {
    const { near, log } = countedPair();

    near.send('unheard', null);

    await vi.waitFor(() => expect(log).toEqual(['near sent unheard', 'far handled unheard']));
  });

  it('counts a request once the far handler settles, before the near side hears the answer', async () => {
    const { near, far, log } = countedPair();
    far.serve('read', async () => 1);

    await near.request('read', []);
    log.push('near answered');

    expect(log).toEqual(['near sent read', 'far handled read', 'near answered']);
  });

  it('counts a request whose far handler threw', async () => {
    const { near, far, log } = countedPair();
    far.serve('fail', () => {
      throw new Error('expected a size, got -1');
    });

    await expect(near.request('fail', [])).rejects.toThrow('expected a size');

    expect(log).toEqual(['near sent fail', 'far handled fail']);
  });
});
