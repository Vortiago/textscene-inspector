import { describe, expect, it } from 'vitest';
import { compareOpaqueDraws, type OpaqueDrawKey } from './drawSort';

const key = (overrides: Partial<OpaqueDrawKey> = {}): OpaqueDrawKey => ({
  priority: 0,
  shaderRank: 0,
  materialRank: 0,
  ...overrides,
});

describe('compareOpaqueDraws', () => {
  it('draws a lower priority first, whatever the ranks', () => {
    const base = key({ priority: 1, shaderRank: 1, materialRank: 1 });
    const link = key({ priority: 0, shaderRank: 2, materialRank: 2 });

    expect(compareOpaqueDraws(link, base)).toBeLessThan(0);
    expect(compareOpaqueDraws(base, link)).toBeGreaterThan(0);
  });

  it('draws priority 127 before priority -128, as the key stores it in 8 unsigned bits', () => {
    expect(compareOpaqueDraws(key({ priority: 127 }), key({ priority: -128 }))).toBeLessThan(0);
  });

  it('draws a negative priority after priority 0, the more negative one first', () => {
    const order = [key({ priority: -1 }), key({ priority: 0 }), key({ priority: -128 })].sort(
      compareOpaqueDraws
    );

    expect(order.map((draw) => draw.priority)).toEqual([0, -128, -1]);
  });

  it('draws a lower shader rank first at equal priority, whatever the material ranks', () => {
    const early = key({ shaderRank: 1, materialRank: 9 });
    const late = key({ shaderRank: 2, materialRank: 1 });

    expect(compareOpaqueDraws(early, late)).toBeLessThan(0);
    expect(compareOpaqueDraws(late, early)).toBeGreaterThan(0);
  });

  it('draws a lower material rank first at equal priority and shader rank', () => {
    const early = key({ shaderRank: 1, materialRank: 1 });
    const late = key({ shaderRank: 1, materialRank: 2 });

    expect(compareOpaqueDraws(early, late)).toBeLessThan(0);
    expect(compareOpaqueDraws(late, early)).toBeGreaterThan(0);
  });

  it('leaves equal keys to the caller', () => {
    expect(compareOpaqueDraws(key({ shaderRank: 3 }), key({ shaderRank: 3 }))).toBe(0);
  });
});
