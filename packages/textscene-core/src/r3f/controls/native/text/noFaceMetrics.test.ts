import { describe, expect, it } from 'vitest';
import { AutowrapMode } from '../../../../godot/text/textServerEnums';
import { EMPTY_FACE_METRICS, NO_FACE_METRICS } from './noFaceMetrics';
import { shapeText } from './textLayout';
import type { FontMetrics } from './fontMetrics';
import { withSpacing } from './fontSpacing';

/** The box code and the advance of each glyph, as `shaped_text_get_glyphs` of Godot 4.6.3 gives at 16 px. */
function boxesOf(
  text: string,
  fontMetrics: FontMetrics,
  options: { preserveControl?: boolean; tabStopsPx?: number[] } = {}
) {
  const layout = shapeText(text, {
    fontSizePx: 16,
    boxWidthPx: 0,
    autowrapMode: AutowrapMode.AUTOWRAP_OFF,
    lineSpacingPx: 0,
    fontMetrics,
    breakMandatory: false,
    hasEndGlyph: false,
    ...options,
  });
  return layout.lines[0]!.glyphs.map(({ controlCodepoint, advance }) => [controlCodepoint, advance]);
}

const NOTHING = [undefined, 0];
const codePoints = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_v, i) => from + i);

describe('NO_FACE_METRICS', () => {
  it.each([...codePoints(0x01, 0x20), ...codePoints(0x7f, 0xa0), 0xad])(
    'draws %i as its two-digit box, a tab, a break and a control included',
    (codePoint) => {
      expect(boxesOf(String.fromCodePoint(codePoint), NO_FACE_METRICS)).toEqual([[codePoint, 8]]);
    }
  );

  it.each([0x200e, 0x2028, 0x2029, 0x2061, 0x0378, 0xe000])(
    'draws %i as its four-digit box, a separator and an unassigned character included',
    (codePoint) => {
      expect(boxesOf(String.fromCodePoint(codePoint), NO_FACE_METRICS)).toEqual([[codePoint, 12]]);
    }
  );

  it.each([0x200b, 0x200c, 0x200d, 0x2060, 0xfeff])('draws nothing for %i, of no width', (codePoint) => {
    expect(boxesOf(String.fromCodePoint(codePoint), NO_FACE_METRICS)).toEqual([NOTHING]);
  });

  it('draws a joiner as its box where the holder keeps controls', () => {
    const options = { preserveControl: true };
    expect(boxesOf('\u200c\u2060', NO_FACE_METRICS, options)).toEqual([
      [0x200c, 12],
      [0x2060, 12],
    ]);
    expect(boxesOf('\u200b\ufeff', NO_FACE_METRICS, options)).toEqual([NOTHING, NOTHING]);
  });

  it('keeps the box of a tab at its pen, and moves the next glyph to the stop', () => {
    expect(boxesOf('a\tb', NO_FACE_METRICS, { tabStopsPx: [50] })).toEqual([
      [0x61, 8],
      [0x09, 42],
      [0x62, 8],
    ]);
  });
});

describe('NO_FACE_METRICS with an embedded object', () => {
  it('keeps the object at its own width, as it takes no font (`text_server_adv.cpp:7368-7387`)', () => {
    const withObject: FontMetrics = {
      ...NO_FACE_METRICS,
      drawsApart: (ch) => ch === '\ufffc',
      getGlyphAdvanceUnits: () => 30,
    };
    expect(boxesOf('a\ufffc', withObject)).toEqual([
      [0x61, 8],
      [undefined, 30],
    ]);
  });
});

describe('NO_FACE_METRICS under a spacing', () => {
  it('keeps the width of each box, as no font adds its spacing', () => {
    const spacing = { top: 0, bottom: 0, space: 7, glyph: 5 };
    const spaced = withSpacing(NO_FACE_METRICS, { spacing, baselineOffset: 0.5 });
    expect(boxesOf('a\n b', spaced)).toEqual([
      [0x61, 8],
      [0x0a, 8],
      [0x20, 8],
      [0x62, 8],
    ]);
  });
});

describe('EMPTY_FACE_METRICS', () => {
  it.each([0x01, 0x09, 0x0a, 0x0b, 0x85, 0x2028, 0x0378])(
    'draws nothing for %i, which the font file takes as its own',
    (codePoint) => {
      expect(boxesOf(String.fromCodePoint(codePoint), EMPTY_FACE_METRICS)).toEqual([NOTHING]);
    }
  );

  it.each([0x20, 0x41, 0xa0, 0xad])('draws %i as its box', (codePoint) => {
    expect(boxesOf(String.fromCodePoint(codePoint), EMPTY_FACE_METRICS)).toEqual([[codePoint, 8]]);
  });

  it.each([0x200b, 0x200c, 0x200d, 0x2060, 0xfeff])('draws nothing for %i, of no width', (codePoint) => {
    expect(boxesOf(String.fromCodePoint(codePoint), EMPTY_FACE_METRICS)).toEqual([NOTHING]);
  });
});
