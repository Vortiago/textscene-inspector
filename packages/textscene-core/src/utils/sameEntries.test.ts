import { describe, expect, it } from 'vitest';
import { sameEntries } from './sameEntries.js';

describe('sameEntries', () => {
  it('holds for two maps with the same keys and values', () => {
    expect(
      sameEntries(
        new Map([
          ['a', 1],
          ['b', 2],
        ]),
        new Map([
          ['b', 2],
          ['a', 1],
        ])
      )
    ).toBe(true);
  });

  it('fails where a value differs', () => {
    expect(sameEntries(new Map([['a', 1]]), new Map([['a', 2]]))).toBe(false);
  });

  it('fails where the sizes differ', () => {
    expect(sameEntries(new Map([['a', 1]]), new Map())).toBe(false);
  });

  it('compares maps of maps, each with its own comparison', () => {
    const nested = (...values: number[]) => new Map(values.map((value, at) => [at, new Map([['a', value]])]));
    const isNear = (x: number, y: number) => Math.abs(x - y) < 0.5;
    const areNear = (a: ReadonlyMap<number, Map<string, number>>, b: typeof a) =>
      sameEntries(a, b, (x, y) => sameEntries(x, y, isNear));
    expect(areNear(nested(1, 2), nested(1.1, 2.1))).toBe(true);
    expect(areNear(nested(1, 2), nested(3, 2))).toBe(false);
    expect(areNear(nested(1, 2), nested(1, 4))).toBe(false);
  });

  it('fails where a key differs and the value is undefined', () => {
    expect(sameEntries(new Map([['a', undefined]]), new Map([['b', undefined]]))).toBe(false);
  });
});
