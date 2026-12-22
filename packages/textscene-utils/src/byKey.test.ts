import { describe, expect, it } from 'vitest';
import { firstBy, groupedBy } from './byKey.js';

describe('groupedBy', () => {
  it('collects the items of one key together, in their order', () => {
    const groups = groupedBy(['apple', 'avocado', 'banana', 'apricot'], (word) => word[0]);
    expect(groups.get('a')).toEqual(['apple', 'avocado', 'apricot']);
    expect(groups.get('b')).toEqual(['banana']);
  });

  it('orders the groups by the first appearance of their key', () => {
    const groups = groupedBy([3, 1, 2, 1, 3], (value) => value);
    expect([...groups.keys()]).toEqual([3, 1, 2]);
  });

  it('keeps an object key apart from an equal object', () => {
    const first = { id: 1 };
    const groups = groupedBy([1, 2, 3], (value) => (value === 2 ? { id: 1 } : first));
    expect(groups.size).toBe(2);
    expect(groups.get(first)).toEqual([1, 3]);
  });

  it('gives no group for no items', () => {
    expect(groupedBy([], (value: number) => value).size).toBe(0);
  });
});

describe('firstBy', () => {
  it('keeps the first item of each key, as `find` would answer', () => {
    const firsts = firstBy(['apple', 'avocado', 'banana'], (word) => word[0]);
    expect([...firsts]).toEqual([
      ['a', 'apple'],
      ['b', 'banana'],
    ]);
  });

  it('keeps an object key apart from an equal object', () => {
    const first = { id: 1 };
    const firsts = firstBy([1, 2, 3], (value) => (value === 2 ? { id: 1 } : first));
    expect(firsts.get(first)).toBe(1);
  });

  it('gives no entry for no items', () => {
    expect(firstBy([], (value: number) => value).size).toBe(0);
  });
});
