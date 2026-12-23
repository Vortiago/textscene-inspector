import { describe, expect, it } from 'vitest';
import { isDrawn, ZERO_SIDES } from '../../../r3f/controls/native/styleBoxFlat';
import { decodeStyleBox } from './decode';
import { decodeStyleBoxLine } from './line';
import { isStyleBoxFlat, styleBoxEmptyBox, styleBoxLineBox, styleBoxTextureBox } from './resolved';
import { decodeStyleBoxTexture } from './texture';

describe('isStyleBoxFlat', () => {
  it('holds for a StyleBoxFlat, a clear one too', () => {
    expect(isStyleBoxFlat(decodeStyleBox('StyleBoxFlat', { bg_color: 'Color(0, 0, 0, 0)' })!)).toBe(true);
  });

  it.each([
    ['empty', styleBoxEmptyBox(ZERO_SIDES)],
    ['line', styleBoxLineBox(decodeStyleBoxLine({}))],
    ['texture', styleBoxTextureBox(decodeStyleBoxTexture({}, null))],
  ])('refuses a box of the %s kind', (_kind, box) => {
    expect(isStyleBoxFlat(box)).toBe(false);
  });
});

describe('styleBoxEmptyBox', () => {
  it('holds its content margins and paints nothing', () => {
    const box = styleBoxEmptyBox({ left: 1, top: 2, right: 3, bottom: 4 });

    expect(box.contentMargin).toEqual({ left: 1, top: 2, right: 3, bottom: 4 });
    expect(isDrawn(box)).toBe(false);
  });
});
