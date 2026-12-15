import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let now = 0;
let frameCallbacks: FrameRequestCallback[] = [];

function runFrame(): void {
  const callbacks = frameCallbacks;
  frameCallbacks = [];
  for (const callback of callbacks) callback(now);
}

/** Lets every resolved turn run its work. */
const settleMicrotasks = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  vi.resetModules();
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => frameCallbacks.push(callback));
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('inFrameTurn', () => {
  it('runs no work before a frame starts', async () => {
    const { inFrameTurn } = await import('./frameBudget');
    const ran = vi.fn();
    void inFrameTurn(ran, 1);
    await settleMicrotasks();
    expect(ran).not.toHaveBeenCalled();
  });

  it('moves the work of a second settle to the next frame once the first spends the budget', async () => {
    const { inFrameTurn } = await import('./frameBudget');
    const order: string[] = [];
    void inFrameTurn(() => {
      order.push('first');
      now += 20;
    }, 1);
    void inFrameTurn(() => order.push('second'), 1);
    await settleMicrotasks();
    runFrame();
    await settleMicrotasks();
    expect(order).toEqual(['first']);
    runFrame();
    await settleMicrotasks();
    expect(order).toEqual(['first', 'second']);
  });

  it('runs a turn after a draw in the same frame that took longer than the budget', async () => {
    const { inFrameTurn } = await import('./frameBudget');
    const ran = vi.fn();
    void inFrameTurn(ran, 1);
    await settleMicrotasks();
    runFrame();
    now += 30;
    await settleMicrotasks();
    expect(ran).toHaveBeenCalledOnce();
  });

  it('moves a step to the next frame once the frame holds a screen of GPU invocations', async () => {
    const { inFrameTurn } = await import('./frameBudget');
    const order: string[] = [];
    void inFrameTurn(() => order.push('first'), 2_000_000);
    void inFrameTurn(() => order.push('second'), 2_000_000);
    await settleMicrotasks();
    runFrame();
    await settleMicrotasks();
    expect(order).toEqual(['first']);
    runFrame();
    await settleMicrotasks();
    expect(order).toEqual(['first', 'second']);
  });

  it('runs a step larger than a screen of invocations alone in its frame (edge case)', async () => {
    const { inFrameTurn } = await import('./frameBudget');
    const ran = vi.fn();
    void inFrameTurn(ran, 50_000_000);
    await settleMicrotasks();
    runFrame();
    await settleMicrotasks();
    expect(ran).toHaveBeenCalledOnce();
  });
});
