import { describe, expect, it } from 'vitest';
import { AutowrapMode } from '../../../../godot/text/textServerEnums';
import { MAX_RASTER_WIDTH_PX } from './canvasTextPainter';
import { plainCanvasLayout } from './canvasTextPainter.testkit';
import { NO_SPACING, withSpacing } from './fontSpacing';
import { rasterLayouts } from './rasterLayouts';
import { createRuntimeFontMetrics } from './runtimeFontMetrics';
import { shapeText, type TextLayoutResult } from './textLayout';

/** At 16 px every glyph advances 8 px, and its ink fills its pen box. */
const FACE = createRuntimeFontMetrics({
  hasGlyph: (ch) => ch !== '\u0001',
  scalars: { unitsPerEm: 1000, ascent: 800, descent: 200 },
  measureWidthUnits: (text) => text.length * 500,
  measureInkUnits: () => ({ left: 0, right: 500, above: 700, below: 0 }),
  cssFontFamily: 'raster-layouts-test',
});

function shaped(text: string, options: Partial<Parameters<typeof shapeText>[1]> = {}): TextLayoutResult {
  return shapeText(text, {
    fontSizePx: 16,
    boxWidthPx: 0,
    autowrapMode: AutowrapMode.AUTOWRAP_OFF,
    lineSpacingPx: 0,
    fontMetrics: FACE,
    ...options,
  });
}

function rasterWidthsPx(layouts: readonly TextLayoutResult[], strokeWidthPx = 0): number[] {
  return layouts.map((layout) => plainCanvasLayout(layout, 0, strokeWidthPx).canvasWidthPx);
}

/** Each character and its pen, line by line. */
function placesOf(layouts: readonly TextLayoutResult[]): [string, number][][] {
  return layouts.map(({ lines }) =>
    lines.flatMap((line) => line.glyphs.map(({ char, x }): [string, number] => [char, x]))
  );
}

describe('rasterLayouts', () => {
  it('is the layout itself where one raster holds the run', () => {
    const layout = shaped('AB');
    expect(rasterLayouts(layout, 0, 1)).toEqual([layout]);
  });

  it('gives the glyphs on each side of a wide tab a raster of their own, at their places', () => {
    const layouts = rasterLayouts(shaped('A\tB', { tabStopsPx: [2 ** 20] }), 0, 1);
    expect(placesOf(layouts)).toEqual([
      [
        ['A', 0],
        ['\t', 8],
      ],
      [['B', 2 ** 20]],
    ]);
  });

  it('keeps each raster of a long line under the texture limit, and each glyph in one raster', () => {
    const layout = shaped('A'.repeat(1000));
    const layouts = rasterLayouts(layout, 0, 1);
    expect(Math.max(...rasterWidthsPx(layouts))).toBeLessThanOrEqual(MAX_RASTER_WIDTH_PX);
    expect(placesOf(layouts).flat()).toEqual(placesOf([layout]).flat());
  });

  // Each glyph is 8 px wide. The slack of the ink, the rounding and the block leave 2042 px and 1979 px.
  it.each([
    [1, 255],
    [64, 247],
  ])('starts a second raster past the glyphs that fit at a block of %i px: %i', (blockPx, fitting) => {
    expect(rasterLayouts(shaped('A'.repeat(fitting)), 0, blockPx)).toHaveLength(1);
    expect(rasterLayouts(shaped('A'.repeat(fitting + 1)), 0, blockPx)).toHaveLength(2);
  });

  it('counts the pads of an outline ring', () => {
    const layouts = rasterLayouts(shaped('A'.repeat(1000)), 300, 1);
    expect(Math.max(...rasterWidthsPx(layouts, 300))).toBeLessThanOrEqual(MAX_RASTER_WIDTH_PX);
  });

  it('spans no further than the ink where the spacing of the font is wider than a raster', () => {
    const spaced = withSpacing(FACE, { spacing: { ...NO_SPACING, glyph: 1e6 }, baselineOffset: 0 });
    const layouts = rasterLayouts(shaped('AB', { fontMetrics: spaced }), 0, 1);
    expect(layouts).toHaveLength(2);
    expect(Math.max(...rasterWidthsPx(layouts))).toBeLessThanOrEqual(MAX_RASTER_WIDTH_PX);
  });

  it('gives a glyph wider than the texture limit a raster of its own', () => {
    const layouts = rasterLayouts(shaped('AB', { fontSizePx: 5000 }), 0, 1);
    expect(placesOf(layouts)).toEqual([[['A', 0]], [['B', 2500]]]);
  });

  it('shares a raster between the glyphs of one column on two lines, each on its line', () => {
    const [left, right] = rasterLayouts(shaped('A\tB\nC\tD', { tabStopsPx: [5000] }), 0, 1);
    const charsByLine = (layout: TextLayoutResult) =>
      layout.lines.map(({ glyphs }) =>
        glyphs
          .map(({ char }) => char)
          .join('')
          .trim()
      );
    expect([charsByLine(left!), charsByLine(right!)]).toEqual([
      ['A', 'C'],
      ['B', 'D'],
    ]);
  });

  it('leaves out a glyph at an infinite pen, which draws nothing', () => {
    const layouts = rasterLayouts(shaped(`${'A'.repeat(300)}\tB`, { tabStopsPx: [Infinity] }), 0, 1);
    expect(placesOf(layouts).flat()).toHaveLength(300);
  });
});
