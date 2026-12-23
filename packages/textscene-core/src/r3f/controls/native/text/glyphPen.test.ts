import { describe, expect, it } from 'vitest';
import type { TextLineLayout } from './textLayout';
import { glyphOriginsPx, linePensPx } from './glyphPen';

const itemSummedOriginsPx = (line: TextLineLayout, originXPx: number) =>
  glyphOriginsPx(line, originXPx, 'fromItemPosition');
const lineSummedOriginsPx = (line: TextLineLayout, originXPx: number) =>
  glyphOriginsPx(line, originXPx, 'alongLine');

/** A space of the bundled face at 16 px, grown by a third of a pixel as a FILL line grows it. */
const GROWN_SPACE_PX = 4.15625 + 1 / 3;

function lineOf(advances: readonly number[]): TextLineLayout {
  let x = 0;
  const glyphs = advances.map((advance) => {
    const glyph = { char: ' ', x, advance };
    x += advance;
    return glyph;
  });
  return { text: '', glyphs, widthPx: x, paragraphIndex: 0 } as unknown as TextLineLayout;
}

describe("glyphOriginsPx 'fromItemPosition'", () => {
  it('sums the pen in 32-bit float, as `Vector2 offset_step` does (label.h:199)', () => {
    const origins = itemSummedOriginsPx(lineOf(Array(13).fill(GROWN_SPACE_PX)), 0);
    expect(origins[12]).toBe(53.874996185302734);
  });

  it('starts the sum at the line origin in its canvas item', () => {
    expect(itemSummedOriginsPx(lineOf([1.5, 1.5]), 0.25)).toEqual([0.25, 1.75]);
  });

  it('steps over the glyphs of another face that a run cut from the line leaves out', () => {
    const line = lineOf([2, 3, 4]);
    const ownFace = { ...line, glyphs: [line.glyphs[0]!, line.glyphs[2]!] };
    expect(itemSummedOriginsPx(ownFace, 0)).toEqual([0, 5]);
  });

  it("adds the glyph's own offset to its pen", () => {
    const line = lineOf([2, 2]);
    line.glyphs[1]!.xOffset = 0.5;
    expect(itemSummedOriginsPx(line, 0)).toEqual([0, 2.5]);
  });
});

describe("glyphOriginsPx 'alongLine'", () => {
  it('sums from zero along the line, then adds the line origin (text_server.cpp:1755,1810)', () => {
    const line = lineOf(Array(13).fill(GROWN_SPACE_PX));
    expect(itemSummedOriginsPx(line, 100.25)[12]).toBe(154.12498474121094);
    expect(lineSummedOriginsPx(line, 100.25)[12]).toBe(154.125);
  });

  it("adds the glyph's own offset after the line origin", () => {
    const line = lineOf([2, 2]);
    line.glyphs[1]!.xOffset = 0.5;
    expect(lineSummedOriginsPx(line, 1)).toEqual([1, 3.5]);
  });
});

describe("glyphOriginsPx 'atGlyphX'", () => {
  const placedOriginsPx = (line: TextLineLayout, originXPx: number) =>
    glyphOriginsPx(line, originXPx, 'atGlyphX');

  it('adds the line origin to the pen in the x of each glyph', () => {
    expect(placedOriginsPx(lineOf([2.25, 2]), 10)).toEqual([10, 12.25]);
  });

  it("adds the glyph's own offset after the line origin", () => {
    const line = lineOf([2, 2]);
    line.glyphs[1]!.xOffset = 0.5;
    expect(placedOriginsPx(line, 1)).toEqual([1, 3.5]);
  });

  it('keeps the pens of a run cut from a far line', () => {
    const line = lineOf([99999960, 10, 10]);
    line.glyphs = [
      { ...line.glyphs[1]!, x: 200 },
      { ...line.glyphs[2]!, x: 210 },
    ];
    expect(placedOriginsPx(line, 0)).toEqual([200, 210]);
  });
});

describe('linePensPx', () => {
  it('starts at the line offset and steps by each advance', () => {
    expect(linePensPx(lineOf([1.5, 2.25, 4]), 0.25)).toEqual([0.25, 1.75, 4]);
  });

  it('rounds each step to 32-bit float, whose steps are 8 px at 1e8', () => {
    // Four glyphs of 10 px, a tab to the stop at 1e8, and two glyphs.
    const line = lineOf([10, 10, 10, 10, 99999960, 10, 10]);
    expect(linePensPx(line, -99999792)).toEqual([
      -99999792, -99999784, -99999776, -99999768, -99999760, 200, 210,
    ]);
  });

  it('has no pen for a line without a glyph', () => {
    expect(linePensPx(lineOf([]), 5)).toEqual([]);
  });
});
