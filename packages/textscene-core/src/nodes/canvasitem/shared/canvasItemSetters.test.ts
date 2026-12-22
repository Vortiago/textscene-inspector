import { describe, expect, it } from 'vitest';
import {
  parseClipChildrenMode,
  parseTextureFilter,
  parseTextureRepeat,
  parseZIndex,
} from './canvasItemSetters';

// Read back from Godot 4.6.3 after it loaded each value: a refused one leaves the default.
describe('the CanvasItem setters that refuse a value', () => {
  it.each([
    ['clip_children', parseClipChildrenMode, '2', ['3', '-1']],
    ['texture_filter', parseTextureFilter, '6', ['7', '-1']],
    ['texture_repeat', parseTextureRepeat, '3', ['4', '-1']],
    ['z_index', parseZIndex, '-4096', ['-4097', '4097']],
  ] as const)('holds the last %s in range and the default past it', (property, parse, last, refused) => {
    expect(parse(last, property)).toBe(Number(last));
    expect(refused.map((value) => parse(value, property))).toEqual([0, 0]);
  });

  it('holds the default of an absent value', () => {
    const setters = [parseClipChildrenMode, parseTextureFilter, parseTextureRepeat, parseZIndex];
    expect(setters.map((parse) => parse(undefined, 'N'))).toEqual([0, 0, 0, 0]);
  });
});
