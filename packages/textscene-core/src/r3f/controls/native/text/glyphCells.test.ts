import { describe, expect, it } from 'vitest';
import { packGlyphCells } from './glyphCells';

describe('packGlyphCells', () => {
  it('parts rects that overlap, with a blank pixel around each cell', () => {
    const rects = [
      { x: 4, y: 7, w: 10, h: 12 },
      { x: 13, y: 5, w: 8, h: 14 },
    ];
    expect(packGlyphCells(rects, 40)).toEqual({
      cells: [
        { x: 1, y: 1, w: 10, h: 12 },
        { x: 12, y: 1, w: 8, h: 14 },
      ],
      widthPx: 40,
      heightPx: 16,
    });
  });

  it('starts a row where the next cell does not fit, below the tallest of the last', () => {
    const rect = { x: 0, y: 0, w: 10, h: 12 };
    const { cells, heightPx } = packGlyphCells([rect, { ...rect, h: 20 }, rect], 24);
    expect(cells.map(({ x, y }) => [x, y])).toEqual([
      [1, 1],
      [12, 1],
      [1, 22],
    ]);
    expect(heightPx).toBe(35);
  });

  it('keeps the place of a glyph within its pixel', () => {
    const { cells } = packGlyphCells([{ x: -2.75, y: 3.5, w: 10, h: 12 }], 40);
    expect(cells).toEqual([{ x: 1.25, y: 1.5, w: 10, h: 12 }]);
  });

  it('widens the rows of a narrow run, so that its raster is no tower', () => {
    const rects = Array.from({ length: 400 }, () => ({ x: 0, y: 0, w: 18, h: 18 }));
    const { widthPx, heightPx } = packGlyphCells(rects, 40);
    expect(widthPx).toBe(400);
    expect(heightPx).toBeLessThan(450);
  });

  it('grows on both sides past 2048 px, as rows of 2048 px would stack 5100 px high', () => {
    const cells = Array.from({ length: 100 }, () => ({ x: 0, y: 0, w: 298, h: 298 }));
    const { widthPx, heightPx } = packGlyphCells(cells, 2048);
    expect(Math.max(widthPx, heightPx)).toBeLessThan(3400);
  });

  it('widens the raster for a glyph wider than a row', () => {
    expect(packGlyphCells([{ x: 0, y: 0, w: 60, h: 12 }], 40).widthPx).toBe(62);
  });
});
