import { describe, expect, it } from 'vitest';
import { hasFinitePen } from './glyphPainter';

describe('hasFinitePen', () => {
  it('takes a glyph with a finite pen and advance', () => {
    expect(hasFinitePen({ x: 40, advance: 10 })).toBe(true);
  });

  it.each([
    { x: 10, advance: Infinity },
    { x: Infinity, advance: 10 },
    { x: 10, advance: NaN },
  ])('refuses the tab to an infinite stop and a glyph after it: %j', (glyph) => {
    expect(hasFinitePen(glyph)).toBe(false);
  });
});
