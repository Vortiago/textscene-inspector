import { describe, expect, it } from 'vitest';
import type { Rgba } from '../../../../godot/math/math';
import type { RichTextRunPlacement } from './nativeSolver';
import { richTextPieces } from './drawOrder';

const WHITE: Rgba = { r: 1, g: 1, b: 1, a: 1 };
const RED: Rgba = { r: 1, g: 0, b: 0, a: 1 };

/** A run by what its order depends on. The painter reads the rest. */
function run(over: Partial<RichTextRunPlacement> = {}): RichTextRunPlacement {
  return {
    lineIndex: 0,
    lineTopPx: 0,
    lineOffsetXPx: 0,
    underline: null,
    color: WHITE,
    outline: { color: RED, sizePx: 0 },
    fontSizePx: 16,
    layout: {} as RichTextRunPlacement['layout'],
    layoutXPx: 0,
    isMarker: false,
    ...over,
  };
}

const OUTLINED = { outline: { color: RED, sizePx: 2 } };
const UNDERLINED = { underline: { positionPx: 1, thicknessPx: 1 } };
const IMAGE = { image: {} as RichTextRunPlacement['image'] };

/** Each piece as its kind and the place of its run in the label. */
const orderOf = (...placements: RichTextRunPlacement[]) =>
  richTextPieces(placements).map(({ kind, runIndex }) => `${kind} ${runIndex}`);

// rich_text_label.cpp:968,1018-1040,1071-1073,1155
describe('richTextPieces: the lines', () => {
  it('draws nothing for a label with no text', () => {
    expect(orderOf()).toEqual([]);
  });

  it('draws the glyphs alone of a run with no outline and no underline', () => {
    expect(orderOf(run())).toEqual(['glyphs 0']);
  });

  it('draws the outlines, then the objects, then the glyphs of a line, whatever their place in it', () => {
    expect(orderOf(run(OUTLINED), run(IMAGE), run(OUTLINED))).toEqual([
      'outline 0',
      'outline 2',
      'object 1',
      'glyphs 0',
      'glyphs 2',
    ]);
  });

  it('draws every piece of a line before the next line', () => {
    const line = (lineIndex: number) => [
      run({ lineIndex, ...OUTLINED, ...UNDERLINED }),
      run({ lineIndex, ...IMAGE }),
    ];
    expect(orderOf(...line(3), ...line(4))).toEqual([
      'outline 0',
      'object 1',
      'glyphs 0',
      'underline 0',
      'outline 2',
      'object 3',
      'glyphs 2',
      'underline 2',
    ]);
  });

  it('draws the marker of an item whole before the line it starts', () => {
    expect(orderOf(run({ isMarker: true, ...OUTLINED }), run(OUTLINED))).toEqual([
      'outline 0',
      'glyphs 0',
      'outline 1',
      'glyphs 1',
    ]);
  });
});

// rich_text_label.cpp:1241-1258,1567-1572
describe('richTextPieces: the underlines', () => {
  it('draws the underline of neighbouring runs after the glyphs of the last one', () => {
    expect(orderOf(run(UNDERLINED), run(UNDERLINED), run())).toEqual([
      'glyphs 0',
      'glyphs 1',
      'underline 0',
      'underline 1',
      'glyphs 2',
    ]);
  });

  it('ends an underline where its colour changes', () => {
    expect(orderOf(run(UNDERLINED), run({ ...UNDERLINED, color: RED }))).toEqual([
      'glyphs 0',
      'underline 0',
      'glyphs 1',
      'underline 1',
    ]);
  });

  it('draws an underline that reaches under an image over the image', () => {
    expect(orderOf(run(UNDERLINED), run({ ...IMAGE, ...UNDERLINED }), run(UNDERLINED))).toEqual([
      'object 1',
      'glyphs 0',
      'glyphs 2',
      'underline 0',
      'underline 1',
      'underline 2',
    ]);
  });
});
