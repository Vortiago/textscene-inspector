import { describe, expect, it } from 'vitest';
import { SKIN_BINDS } from '../godot/classdb/handRolledFamilies.js';
import { ITEM_LIST_ITEMS } from '../godot/classdb/propertyListFamilies.js';
import { countedElements, visitCountedWrites } from './countedWrites.js';
import { overlayPropertyWrites } from './overridePropertyWrites.js';

const held = (properties: Record<string, string>) =>
  Object.fromEntries(
    [...countedElements(properties, ITEM_LIST_ITEMS)].map(([index, leaves]) => [index, leaves.get('text')])
  );

describe('countedElements', () => {
  it('holds each write below the count', () => {
    expect(held({ item_count: '2', 'item_0/text': '"a"', 'item_1/text': '"b"' })).toEqual({
      0: '"a"',
      1: '"b"',
    });
  });

  it('drops a write above the count and a write past it', () => {
    expect(held({ 'item_0/text': '"a"', item_count: '1', 'item_1/text': '"b"' })).toEqual({});
  });

  it('holds nothing without a count', () => {
    expect(held({ 'item_0/text': '"a"' })).toEqual({});
  });

  it('keeps the length for a negative count', () => {
    const base = { item_count: '1', 'item_0/text': '"a"' };
    const overridden = overlayPropertyWrites(base, { item_count: '-1', 'item_0/text': '"b"' });
    expect(held(overridden)).toEqual({ 0: '"b"' });
  });

  it.each([
    ['"six"', {}],
    ['Vector2(1, 2)', {}],
    ['"1"', { 0: '"b"' }],
  ])('holds the length that Godot converts the count %s to', (count, elements) => {
    const base = { item_count: '2', 'item_0/text': '"a"' };
    const overridden = overlayPropertyWrites(base, { item_count: count, 'item_0/text': '"b"' });
    expect(held(overridden)).toEqual(elements);
  });

  it('measures each write of an instance override against the length at its own line', () => {
    const base = { item_count: '1', 'item_0/text': '"a"' };
    const overridden = overlayPropertyWrites(base, { 'item_1/text': '"early"', item_count: '2' });
    expect(held(overridden)).toEqual({ 0: '"a"' });
  });

  it('takes the leaf resolver of a to_int family', () => {
    const binds = countedElements({ bind_count: '1', 'bind/0/bone/x': '3' }, SKIN_BINDS, () => 'bone');
    expect(binds.get(0)?.get('bone')).toBe('3');
  });
});

describe('visitCountedWrites', () => {
  const visits = (properties: Record<string, string>) => {
    const seen: [string, string, number][] = [];
    visitCountedWrites(properties, 'count', (...visit) => seen.push(visit));
    return seen;
  };

  it('visits each other write with the length at its line', () => {
    expect(visits({ a: '1', count: '2', b: '3' })).toEqual([
      ['a', '1', 0],
      ['b', '3', 2],
    ]);
  });

  it('keeps the length over a negative count, which the setter refuses', () => {
    expect(visits(overlayPropertyWrites({ count: '2' }, { count: '-1', a: '1' }))).toEqual([['a', '1', 2]]);
  });

  it('visits nothing where the count stands alone', () => {
    expect(visits({ count: '2' })).toEqual([]);
  });
});
