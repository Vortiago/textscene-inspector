import { describe, expect, it } from 'vitest';
import { BONE_TWIST_DISPERSER_3D_SETTINGS } from '../godot/classdb/skeletonModifierFamilies.js';
import { overlayPropertyWrites } from '../parser/overridePropertyWrites.js';
import { elementWrites } from './elementWrites.js';

/** The path and the value of each write below each element, with a `!` before one that Godot drops. */
function lines(...bodies: Record<string, string>[]): Record<number, string[]> {
  const properties = bodies.reduce((above, below) => overlayPropertyWrites(above, below));
  const elements = elementWrites(properties, BONE_TWIST_DISPERSER_3D_SETTINGS);
  return Object.fromEntries(
    [...elements].map(([element, writes]) => [
      element,
      writes.map(({ path, value, lands }) => `${lands ? '' : '!'}${path}=${value}`),
    ])
  );
}

describe('elementWrites', () => {
  it('groups the writes by element, in file order', () => {
    const body = { setting_count: '2', 'settings/1/a': '1', 'settings/0/b/c': '2', 'settings/01/d': '3' };
    expect(lines(body)).toEqual({ 0: ['b/c=2'], 1: ['a=1', 'd=3'] });
  });

  it('keeps each write of a key that stands twice', () => {
    expect(lines({ setting_count: '1', 'settings/0/a': '1' }, { 'settings/0/a': '2' })).toEqual({
      0: ['a=1', 'a=2'],
    });
  });

  it('marks a write above the count that makes its element', () => {
    expect(lines({ 'settings/0/a': '1', setting_count: '1', 'settings/0/b': '2' })).toEqual({
      0: ['!a=1', 'b=2'],
    });
  });

  it('marks the writes of an element that a lower count cuts', () => {
    const sized = { setting_count: '2', 'settings/1/a': '1' };
    const regrown = { setting_count: '2', 'settings/1/b': '2' };
    expect(lines(sized, { setting_count: '1' }, regrown)).toEqual({ 1: ['!a=1', 'b=2'] });
  });

  it('leaves out an element past the last count and a negative one', () => {
    expect(lines({ setting_count: '1', 'settings/1/a': '1', 'settings/-1/a': '1' })).toEqual({});
  });

  it('keeps the length over a negative count, which the setter refuses', () => {
    expect(lines({ setting_count: '1' }, { setting_count: '-1', 'settings/0/a': '1' })).toEqual({
      0: ['a=1'],
    });
  });

  it.each([
    ['many', '1'],
    ['1', 'many'],
  ])('gives nothing where a rule cannot read one of the counts %s and %s', (first, last) => {
    expect(lines({ setting_count: first, 'settings/0/a': '1' }, { setting_count: last })).toEqual({});
  });
});
