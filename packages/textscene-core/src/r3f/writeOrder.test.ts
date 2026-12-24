import { describe, expect, it, vi } from 'vitest';
import { nextWrite } from './writeOrder';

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
