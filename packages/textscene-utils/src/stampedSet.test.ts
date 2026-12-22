import { describe, expect, it } from 'vitest';
import { StampedSet } from './stampedSet.js';

describe('StampedSet', () => {
  it('has an item it was given', () => {
    const set = new StampedSet<object>();
    const item = {};
    set.add(item);

    expect([set.has(item), set.has({})]).toEqual([true, false]);
  });

  it('has no item before the first add', () => {
    expect(new StampedSet<object>().has({})).toBe(false);
  });

  it('forgets every item when emptied', () => {
    const set = new StampedSet<object>();
    const item = {};
    set.add(item);
    set.empty();

    expect(set.has(item)).toBe(false);
  });

  it('has an item added again after it was emptied', () => {
    const set = new StampedSet<object>();
    const item = {};
    set.add(item);
    set.empty();
    set.add(item);

    expect(set.has(item)).toBe(true);
  });
});
