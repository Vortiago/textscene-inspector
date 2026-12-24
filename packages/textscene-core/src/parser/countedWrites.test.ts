import { describe, expect, it } from 'vitest';
import { SKIN_BINDS } from '../godot/classdb/handRolledFamilies.js';
import { ITEM_LIST_ITEMS } from '../godot/classdb/propertyListFamilies.js';
import { countedElements, visitCountedWrites } from './countedWrites.js';
import { overlayPropertyWrites } from './overridePropertyWrites.js';

const held = (properties: Record<string, string>) => {
  const { elements } = countedElements(properties, ITEM_LIST_ITEMS);
  return Object.fromEntries([...elements].map(([index, leaves]) => [index, leaves.get('text')]));
};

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

  // Godot 4.6.3 loads each length and text from an instance override of an ItemList of two.
  it.each([
    ['-1', 2, { 0: '"b"' }],
    ['"six"', 0, {}],
    ['Vector2(1, 2)', 0, {}],
    ['"1"', 1, { 0: '"b"' }],
  ])('takes the count %s as the length %i', (count, length, texts) => {
    const base = { item_count: '2', 'item_0/text': '"a"' };
    const overridden = overlayPropertyWrites(base, { item_count: count, 'item_0/text': '"b"' });
    expect(countedElements(overridden, ITEM_LIST_ITEMS).length).toBe(length);
    expect(held(overridden)).toEqual(texts);
  });

  it('drops an element that a lower count cuts, also when a later count grows the array again', () => {
    const base = { item_count: '2', 'item_0/text': '"a"', 'item_1/text': '"b"' };
    const cut = overlayPropertyWrites(base, { item_count: '1' });
    expect(held(cut)).toEqual({ 0: '"a"' });
    expect(held(overlayPropertyWrites(cut, { item_count: '2' }))).toEqual({ 0: '"a"' });
  });

  it('measures each write of an instance override against the length at its own line', () => {
    const base = { item_count: '1', 'item_0/text': '"a"' };
    const overridden = overlayPropertyWrites(base, { 'item_1/text': '"early"', item_count: '2' });
    expect(held(overridden)).toEqual({ 0: '"a"' });
  });

  it('takes the leaf resolver of a to_int family', () => {
    const { elements: binds } = countedElements(
      { bind_count: '1', 'bind/0/bone/x': '3' },
      SKIN_BINDS,
      () => 'bone'
    );
    expect(binds.get(0)?.get('bone')).toBe('3');
  });
});

describe('visitCountedWrites', () => {
  const visits = (properties: Record<string, string>) => {
    const seen: [string, string, number][] = [];
    visitCountedWrites(properties, 'count', (key, value, keptBelow) => seen.push([key, value, keptBelow]));
    return seen;
  };

  it('visits each write above the count with 0', () => {
    expect(visits({ a: '1', count: '2', b: '3' })).toEqual([
      ['a', '1', 0],
      ['b', '3', 2],
    ]);
  });

  it('keeps the length over a negative count, which the setter refuses', () => {
    expect(visits(overlayPropertyWrites({ count: '2' }, { count: '-1', a: '1' }))).toEqual([['a', '1', 2]]);
  });

  it('visits a write with the smallest length from its line on', () => {
    const cut = overlayPropertyWrites({ count: '3', a: '1' }, { count: '1', b: '2' });
    expect(visits(overlayPropertyWrites(cut, { count: '2', c: '3' }))).toEqual([
      ['a', '1', 1],
      ['b', '2', 1],
      ['c', '3', 2],
    ]);
  });

  it('gives the length at the line of each write', () => {
    const seen: [string, number][] = [];
    const properties = overlayPropertyWrites({ a: '1', count: '3', b: '2' }, { count: '1', c: '3' });
    visitCountedWrites(properties, 'count', (key, _value, _keptBelow, length) => seen.push([key, length]));
    expect(seen).toEqual([
      ['a', 0],
      ['b', 3],
      ['c', 1],
    ]);
  });

  it('takes the length after each count from its caller', () => {
    const seen: number[] = [];
    const visit = (_key: string, _value: string, keptBelow: number) => seen.push(keptBelow);
    expect(visitCountedWrites({ count: '[1, 2]', a: '1' }, 'count', visit, () => 7)).toBe(7);
    expect(seen).toEqual([7]);
  });

  it('gives the last length, and visits nothing where the count stands alone', () => {
    expect(visits({ count: '2' })).toEqual([]);
    expect(visitCountedWrites({ count: '2' }, 'count', () => {})).toBe(2);
    expect(visitCountedWrites({}, 'count', () => {})).toBe(0);
  });
});
