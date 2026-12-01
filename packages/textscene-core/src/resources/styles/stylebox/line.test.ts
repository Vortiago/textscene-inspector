import { describe, expect, it } from 'vitest';
import { decodeStyleBoxLine } from './line';

describe('decodeStyleBoxLine', () => {
  it('decodes every authored line property', () => {
    const box = decodeStyleBoxLine({
      color: 'Color(1, 0, 0, 1)',
      thickness: '2',
      vertical: 'true',
      grow_begin: '3',
      grow_end: '4',
      content_margin_left: '5',
      content_margin_top: '6',
      content_margin_right: '7',
      content_margin_bottom: '8',
    });
    expect(box).toEqual({
      color: { r: 1, g: 0, b: 0, a: 1 },
      thickness: 2,
      vertical: true,
      growBegin: 3,
      growEnd: 4,
      margin: { left: 5, top: 6, right: 7, bottom: 8 },
    });
  });

  it('falls back to style_box_line.h defaults for an unset field, resolving margin via get_style_margin (horizontal)', () => {
    // style_box_line.cpp:33-43: vertical=false → thickness/2 on top/bottom, 0 on left/right.
    const box = decodeStyleBoxLine({});
    expect(box).toEqual({
      color: { r: 0, g: 0, b: 0, a: 1 },
      thickness: 1,
      vertical: false,
      growBegin: 1,
      growEnd: 1,
      margin: { left: 0, top: 0.5, right: 0, bottom: 0.5 },
    });
  });

  it('uses half the thickness for the side margins of a vertical line', () => {
    const box = decodeStyleBoxLine({ vertical: 'true', thickness: '4' });
    expect(box.margin).toEqual({ left: 2, top: 0, right: 2, bottom: 0 });
  });
});
