import { describe, expect, it, vi } from 'vitest';
import { createPortChannel, type LooseProtocol, type MessageEndpoint } from './portChannel';
import { channelPair, NO_COUNT } from './portChannel.testkit';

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
      far.on('tick', (n) => {
        heard.push(n as number);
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

describe('a port channel listener', () => {
  it('refuses a second listener for one event name, naming it', () => {
    const { far } = pair();
    far.on('tick', () => {});
    expect(() => far.on('tick', () => {})).toThrow('expected one listener for "tick", got a second');
  });

  it('takes a new listener once the first stops listening', async () => {
    const { near, far } = pair();
    const stop = far.on('tick', () => {});
    stop();
    const heard = new Promise((resolve) => far.on('tick', resolve));
    near.send('tick', 7);
    expect(await heard).toBe(7);
  });
});

interface Typed {
  page: { events: { tick: number }; serves: { add(a: number, b: number): number } };
  worker: { events: { tock: string }; serves: Record<never, never> };
}

describe('a typed port channel', () => {
  it('checks each message name and payload against its protocol', async () => {
    const { page, worker } = channelPair<Typed>();
    page.serve('add', (a, b) => a + b);
    worker.on('tick', (n: number) => void n);
    // @ts-expect-error A payload of the wrong type.
    page.send('tick', 'one');
    // @ts-expect-error A name the protocol does not hold.
    page.send('tock', 'one');
    // @ts-expect-error The worker does not serve `add`.
    worker.serve('add', () => 0);
    const sum: number = await worker.request('add', [2, 3]);
    expect(sum).toBe(5);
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

describe('createPortChannel on a bare endpoint', () => {
  function bareEndpoint() {
    const posted: unknown[] = [];
    let listener: ((event: MessageEvent) => void) | undefined;
    const endpoint: MessageEndpoint = {
      postMessage: (message) => void posted.push(message),
      addEventListener: (_type, added) => void (listener = added),
      removeEventListener: () => void (listener = undefined),
      start: vi.fn(),
    };
    const deliver = (data: unknown) => listener?.({ data } as MessageEvent);
    return { endpoint, posted, deliver };
  }

  it('starts the endpoint so a port delivers', () => {
    const { endpoint } = bareEndpoint();

    createPortChannel(endpoint, NO_COUNT);

    expect(endpoint.start).toHaveBeenCalledOnce();
  });

  it('ignores a reply nobody waits for', () => {
    const { endpoint, deliver } = bareEndpoint();
    createPortChannel(endpoint, NO_COUNT);

    expect(() => deliver({ kind: 'reply', id: 99, ok: true, value: 1 })).not.toThrow();
  });

  it('numbers each request so a reply settles its own', async () => {
    const { endpoint, posted, deliver } = bareEndpoint();
    const channel = createPortChannel<LooseProtocol['page'], LooseProtocol['worker']>(endpoint, NO_COUNT);

    const first = channel.request('a', []);
    const second = channel.request('b', []);
    deliver({ kind: 'reply', id: 2, ok: true, value: 'second' });
    deliver({ kind: 'reply', id: 1, ok: true, value: 'first' });

    expect(posted).toMatchObject([
      { id: 1, method: 'a' },
      { id: 2, method: 'b' },
    ]);
    expect([await first, await second]).toEqual(['first', 'second']);
  });
});
