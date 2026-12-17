import { describe, expect, it } from 'vitest';
import { hasLayout, lastLayoutOf } from './layoutEntries.js';
import type { GlobalQualifiers } from './templateTree.js';

const qualifiersOf = (...names: string[]): GlobalQualifiers => ({
  layout: names.map((name) => ({ name })),
  words: [],
});

describe('hasLayout', () => {
  it('finds an entry by its name', () => {
    expect(hasLayout(qualifiersOf('std430', 'binding'), 'binding')).toBe(true);
  });

  it('refuses a name the layout does not hold', () => {
    expect(hasLayout(qualifiersOf('std430'), 'binding')).toBe(false);
  });

  it('refuses any name in an empty layout', () => {
    expect(hasLayout(qualifiersOf(), 'std430')).toBe(false);
  });
});

describe('lastLayoutOf', () => {
  const PACKINGS = ['std140', 'std430'] as const;

  it('picks the last of two rival entries', () => {
    expect(lastLayoutOf(qualifiersOf('std430', 'binding', 'std140'), PACKINGS)).toBe('std140');
  });

  it('picks the only entry that matches', () => {
    expect(lastLayoutOf(qualifiersOf('binding', 'std430'), PACKINGS)).toBe('std430');
  });

  it('ignores an entry outside the names', () => {
    expect(lastLayoutOf(qualifiersOf('std140', 'binding'), PACKINGS)).toBe('std140');
  });

  it('returns nothing when no entry matches', () => {
    expect(lastLayoutOf(qualifiersOf('binding'), PACKINGS)).toBeUndefined();
  });

  it('returns nothing for an empty layout', () => {
    expect(lastLayoutOf(qualifiersOf(), PACKINGS)).toBeUndefined();
  });
});
