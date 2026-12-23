import { describe, expect, it } from 'vitest';
import type { GlyphPlacement } from '../../../../r3f/controls/native/text/textLayout';
import { textEditWhitespaceIcons } from './whitespaceIcons';

const SIZES = { tab: { x: 11, y: 9 }, space: { x: 6, y: 8 } };
const BOTH = { drawTabs: true, drawSpaces: true };

/** `chars` as glyphs 10 px wide, in a row of the default face at 16 px: 18 px above the baseline, 5 below. */
function rowOf(chars: string, overrides: { ascentPx?: number; descentPx?: number; textTopPx?: number } = {}) {
  const { ascentPx = 18, descentPx = 5, textTopPx = 6 } = overrides;
  const glyphs = [...chars].map((char, index) => ({ char, x: index * 10, advance: 10 })) as GlyphPlacement[];
  return { line: { glyphs, ascentPx, descentPx }, originXPx: 4, textTopPx, walkedGlyphCount: glyphs.length };
}

const namesOf = (chars: string, draws: { drawTabs?: boolean; drawSpaces?: boolean }) =>
  textEditWhitespaceIcons(rowOf(chars), 4, draws, SIZES).map(({ name, glyphIndex }) => [glyphIndex, name]);

describe('textEditWhitespaceIcons: which glyphs take an icon', () => {
  it('gives a tab and a space their own icon', () => {
    expect(namesOf('a\t b', BOTH)).toEqual([
      [1, 'tab'],
      [2, 'space'],
    ]);
    expect(namesOf('a\t b', { drawTabs: true })).toEqual([[1, 'tab']]);
    expect(namesOf('a\t b', {})).toEqual([]);
  });

  it('gives a tab the space icon while only draw_spaces is set (text_server_adv.cpp:6371-6378)', () => {
    expect(namesOf('a\t b', { drawSpaces: true })).toEqual([
      [1, 'space'],
      [2, 'space'],
    ]);
  });

  it('gives every whitespace character an icon, and a vertical tab the tab icon', () => {
    expect(namesOf('\u00a0\u3000\u2003\u000b', BOTH).map(([, name]) => name)).toEqual([
      'space',
      'space',
      'space',
      'tab',
    ]);
  });

  it('gives none to a glyph the walk never visits (text_edit.cpp:1736-1738)', () => {
    const row = { ...rowOf('  '), walkedGlyphCount: 1 };
    expect(textEditWhitespaceIcons(row, 4, BOTH, SIZES)).toHaveLength(1);
  });

  it('gives none to a glyph left of the begin margin, as in a long right-to-left row (text_edit.cpp:1689)', () => {
    const row = { ...rowOf('  '), originXPx: -5 };
    expect(textEditWhitespaceIcons(row, 4, BOTH, SIZES).map(({ glyphIndex }) => glyphIndex)).toEqual([1]);
  });
});

describe('textEditWhitespaceIcons: where an icon lands (text_edit.cpp:1713-1718)', () => {
  const rectsOf = (row: ReturnType<typeof rowOf>, sizes = SIZES) =>
    textEditWhitespaceIcons(row, 4, BOTH, sizes).map(({ rect }) => rect);

  it('puts a tab at its pen and a space in the middle of its advance', () => {
    expect(rectsOf(rowOf('\t ')).map(({ x }) => x)).toEqual([0, 12]);
  });

  it('truncates the inset of a space icon wider than its advance', () => {
    const wide = { ...SIZES, space: { x: 15, y: 8 } };
    expect(rectsOf(rowOf(' '), wide)[0]!.x).toBe(-2);
  });

  it('centres on the 23 px of text, a half pixel down', () => {
    expect(rectsOf(rowOf('\t ')).map(({ y }) => y)).toEqual([7, 8]);
  });

  it('truncates the baseline and the offset from it apart under a fractional ascent', () => {
    // Baseline trunc(6 + 2.6) = 8, offset trunc((23 - 8) / 2 - 2.6) = 4, so 12 of which 6 are the text top.
    expect(rectsOf(rowOf(' ', { ascentPx: 2.6, descentPx: 19.6 }))[0]!.y).toBe(6);
    // Baseline trunc(6 + 10.4) = 16, offset trunc((15 - 8) / 2 - 10.4) = -6.
    expect(rectsOf(rowOf(' ', { ascentPx: 10.4, descentPx: 4.5 }))[0]!.y).toBe(4);
  });
});
