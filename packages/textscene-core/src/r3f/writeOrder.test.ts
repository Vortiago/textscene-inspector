import { describe, expect, it, vi } from 'vitest';
import { enterFrame, flushedAt, nextWrite } from './writeOrder';

describe('nextWrite', () => {
  it('comes after each write before it', () => {
    const first = nextWrite();
    expect(nextWrite()).toBeGreaterThan(first);
  });

  it('comes after zero at the first write, because zero stands for no write', async () => {
    vi.resetModules();
    const { nextWrite: firstWrite } = await import('./writeOrder');
    expect(firstWrite()).toBeGreaterThan(0);
  });

  it('gives no place twice', () => {
    const places = Array.from({ length: 5 }, () => nextWrite());
    expect(new Set(places).size).toBe(5);
  });
});

describe('enterFrame', () => {
  it('gives the callers of one frame the same one, and the first of the next a new one', () => {
    const [first, second] = [enterFrame(0), enterFrame(0)];
    expect(second).toBe(first);
    const next = enterFrame(first);
    expect([next, enterFrame(second)]).toEqual([first + 1, next]);
  });

  it('puts each write after those of the frame before', () => {
    const frame = enterFrame(0);
    const before = nextWrite();
    enterFrame(frame);
    expect(nextWrite()).toBeGreaterThan(before);
  });

  it('leaves the count where another caller has started the frame', () => {
    const frame = enterFrame(enterFrame(0));
    const first = nextWrite();
    enterFrame(frame - 1);
    expect(nextWrite()).toBe(first + 1);
  });
});

describe('flushedAt', () => {
  it('comes after a sample that the same frame takes later', () => {
    const relay = flushedAt(nextWrite());
    expect(nextWrite()).toBeLessThan(relay);
  });

  it('comes before each sample of the next frame', () => {
    const frame = enterFrame(0);
    const relay = flushedAt(nextWrite());
    enterFrame(frame);
    expect(nextWrite()).toBeGreaterThan(relay);
  });

  it('keeps the order of two relays', () => {
    const [first, second] = [flushedAt(nextWrite()), flushedAt(nextWrite())];
    expect(second).toBeGreaterThan(first);
  });
});
