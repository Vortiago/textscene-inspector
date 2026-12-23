import { describe, expect, it } from 'vitest';
import { AutowrapMode, LineBreakFlag } from '../../../../godot/text/textServerEnums';
import { shapeText, type ShapeTextOptions } from './textLayout';

const NO_TRIM = 0;

/** The text of each line at 16 px. Every expected value is what Godot 4.6.3 gives for the same call. */
function wrappedLines(text: string, boxWidthPx: number, options: Partial<ShapeTextOptions> = {}): string[] {
  return shapeText(text, {
    fontSizePx: 16,
    boxWidthPx,
    autowrapMode: AutowrapMode.AUTOWRAP_WORD,
    lineSpacingPx: 0,
    ...options,
  }).lines.map((line) => line.text);
}

describe('shapeText in a box narrower than its words', () => {
  it('gives a Label no line past its last word', () => {
    expect(wrappedLines('with dog jumps', 10, { paragraphSeparator: '\n' })).toEqual([
      'with',
      'dog',
      'jumps\u200b',
    ]);
  });

  it('gives a paragraph with no terminator no line past its last word', () => {
    expect(wrappedLines('with dog jumps', 10)).toEqual(['with', 'dog', 'jumps']);
  });

  it('puts the terminator on its own line where a break falls between any two glyphs', () => {
    const options = { paragraphSeparator: '\n', autowrapMode: AutowrapMode.AUTOWRAP_ARBITRARY };
    expect(wrappedLines('W', 5, options)).toEqual(['W', '\u200b']);
  });

  it('keeps the spaces at the end of the text on the last line, past every trim', () => {
    expect(wrappedLines('dog  ', 20)).toEqual(['dog  ']);
  });
});

describe('shapeText over a run of spaces', () => {
  it.each([
    ['two spaces', 'fox  the', ['fox  ', 'the']],
    ['two tabs', 'fox\t\tthe', ['fox\t\t', 'the']],
    ['a tab before a space', 'fox\t the', ['fox\t ', 'the']],
    ['two em spaces', 'fox\u2003\u2003the', ['fox\u2003\u2003', 'the']],
  ])('breaks once, after the last of %s', (_name, text, lines) => {
    expect(wrappedLines(text, 14, { autowrapTrimFlags: NO_TRIM })).toEqual(lines);
  });

  it('breaks between a space and a tab after it', () => {
    expect(wrappedLines('fox \tthe', 14, { autowrapTrimFlags: NO_TRIM })).toEqual(['fox ', '\t', 'the']);
  });

  it('breaks at no space before a hard break', () => {
    expect(wrappedLines('fox  \nthe', 20, { autowrapTrimFlags: NO_TRIM })).toEqual(['fox  \n', 'the']);
  });

  it('breaks at no space before the terminator', () => {
    const options = { paragraphSeparator: '\n', autowrapTrimFlags: LineBreakFlag.TRIM_START_EDGE_SPACES };
    expect(wrappedLines('fox ', 14, options)).toEqual(['fox \u200b']);
  });
});

describe('shapeText past a hard break with AUTOWRAP_WORD_SMART', () => {
  const smart = { autowrapMode: AutowrapMode.AUTOWRAP_WORD_SMART };

  it('keeps a long word whole where the line above holds a word break', () => {
    expect(wrappedLines('a b c\nextravagant', 60, smart)).toEqual(['a b c', 'extravagant']);
  });

  it('splits a long word where the line above holds no word break', () => {
    expect(wrappedLines('abc\nextravagant', 60, smart)).toEqual(['abc', 'extrava', 'gant']);
  });
});

describe('shapeText with a terminator that is a span of its own, as in RichTextLabel', () => {
  const options = { paragraphSeparator: '\n', isTerminatorOwnSpan: true };

  it.each([
    ['a letter', 'with\nI', 30, ['with', '\u200b', 'I']],
    ['a space', 'dog \nover', 24, ['dog', '\u200b', 'over']],
    ['a word of a longer line', 'fox jumps\nI', 40, ['fox', 'jumps', '\u200b', 'I']],
  ])('puts it on a line of its own after %s that fills the box', (_name, text, boxWidthPx, lines) => {
    expect(wrappedLines(text, boxWidthPx, options)).toEqual(lines);
  });

  it('keeps it on the line of a word that leaves room', () => {
    expect(wrappedLines('dog\nI', 60, options)).toEqual(['dog\u200b', 'I']);
  });

  it('keeps it alone on the line of an empty paragraph', () => {
    expect(wrappedLines('\nI', 60, options)).toEqual(['\u200b', 'I']);
  });
});
