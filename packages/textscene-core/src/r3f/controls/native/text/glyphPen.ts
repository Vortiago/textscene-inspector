import type { GlyphPlacement, TextLineLayout } from './textLayout';

/** Where a Godot holder starts the 32-bit pen sum of a line. */
export type PenSum =
  /** line_edit.cpp:1487 */
  | 'fromItemPosition'
  /** At zero, with the line origin added to each pen: `shaped_text_draw` (`text_server.cpp:1755`). */
  | 'alongLine'
  /** Before the run, in the x of each glyph (`linePensPx`). */
  | 'atGlyphX';

/** @canonical Each glyph's origin in its canvas item, its pen summed in 32-bit float as `penSum` says. */
export function glyphOriginsPx(line: TextLineLayout, lineOriginXPx: number, penSum: PenSum): number[] {
  switch (penSum) {
    case 'fromItemPosition':
      return itemSummedOriginsPx(line, lineOriginXPx);
    case 'alongLine':
      return lineSummedOriginsPx(line, lineOriginXPx);
    case 'atGlyphX':
      return placedOriginsPx(line, lineOriginXPx);
  }
}

/** @canonical The 32-bit pen of each glyph of a whole line, summed from the line's offset. */
export function linePensPx(line: TextLineLayout, lineOffsetXPx: number): number[] {
  // label.h:199,230, rich_text_label.cpp:1155,1508
  let pen = Math.fround(lineOffsetXPx);
  return line.glyphs.map(({ advance }) => {
    const glyphPen = pen;
    pen = Math.fround(pen + Math.fround(advance));
    return glyphPen;
  });
}

// The x step, not the advance: a run cut from a line of several faces skips the advances of the others.
function itemSummedOriginsPx(line: TextLineLayout, lineOriginXPx: number): number[] {
  const firstX = line.glyphs[0]?.x ?? 0;
  let pen = Math.fround(lineOriginXPx + firstX);
  let previousX = firstX;
  return line.glyphs.map((glyph) => {
    pen = Math.fround(pen + Math.fround(glyph.x - previousX));
    previousX = glyph.x;
    return withOwnOffset(pen, glyph);
  });
}

function lineSummedOriginsPx(line: TextLineLayout, lineOriginXPx: number): number[] {
  const firstX = line.glyphs[0]?.x ?? 0;
  const origin = Math.fround(lineOriginXPx + firstX);
  let sum = 0;
  let previousX = firstX;
  return line.glyphs.map((glyph) => {
    sum = Math.fround(sum + Math.fround(glyph.x - previousX));
    previousX = glyph.x;
    return withOwnOffset(Math.fround(origin + sum), glyph);
  });
}

function placedOriginsPx(line: TextLineLayout, lineOriginXPx: number): number[] {
  const origin = Math.fround(lineOriginXPx);
  return line.glyphs.map((glyph) => withOwnOffset(Math.fround(origin + glyph.x), glyph));
}

const withOwnOffset = (pen: number, glyph: GlyphPlacement) =>
  Math.fround(pen + Math.fround(glyph.xOffset ?? 0));
