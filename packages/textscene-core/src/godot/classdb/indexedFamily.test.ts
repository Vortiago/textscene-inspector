import { describe, expect, it } from 'vitest';
import { defineIndexedFamily, familyKeyRegex } from './indexedFamily.js';

const unbounded = { countKey: { key: null, cite: 'example.cpp:1' } } as const;
const assigned = { outOfBounds: { policy: 'assigned', at: 'example.cpp:2' } } as const;
const GATED = defineIndexedFamily({
  owner: 'Gated',
  prefix: 'layer_',
  indexParse: 'is_valid_int',
  ...unbounded,
  ...assigned,
});
const UNGATED = defineIndexedFamily({
  owner: 'Ungated',
  prefix: 'item/',
  indexParse: 'to_int',
  ...unbounded,
  ...assigned,
});

describe('familyKeyRegex', () => {
  it('captures the index after the prefix, then the groups of the tail', () => {
    expect(familyKeyRegex(GATED, '/(name|enabled)$').exec('layer_+2/name')?.slice(1)).toEqual(['+2', 'name']);
  });

  it('refuses an index text the is_valid_int gate rejects', () => {
    expect(familyKeyRegex(GATED, '/(name)$').test('layer_x/name')).toBe(false);
  });

  it('takes the whole segment as the index under to_int', () => {
    expect(familyKeyRegex(UNGATED, '/([^/]+)').exec('item/x/name/extra')?.slice(1)).toEqual(['x', 'name']);
  });

  it('reads a # in the tail as a nested index', () => {
    expect(familyKeyRegex(GATED, '/terrain_(#)/(.+)$').exec('layer_0/terrain_-1/color')?.slice(1)).toEqual([
      '0',
      '-1',
      'color',
    ]);
  });
});
