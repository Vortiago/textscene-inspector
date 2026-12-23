import { describe, expect, it } from 'vitest';
import { controlNode, solveNode, withThemeItems } from '../../../../r3f/controls/native/testing/solveNode';
import { flatStyleBox } from '../../../../r3f/controls/native/styleBoxFlat';
import { richTextWrapWidthPx, richTextLabelStyleBox, richTextLabelTextRect } from './textRect';

const BLACK = { r: 0, g: 0, b: 0, a: 1 };
const PADDED = flatStyleBox(BLACK, { contentMargin: { left: 10, top: 12, right: 14, bottom: 5 } });

function label(styleBoxes = {}) {
  return withThemeItems({
    ...solveNode(),
    path: 'Label',
    node: controlNode('Label', 'RichTextLabel'),
    styleBoxes,
  });
}

describe('richTextLabelStyleBox', () => {
  it('is the normal box that an override or a Theme sets', () => {
    expect(richTextLabelStyleBox(label({ normal: PADDED }))).toBe(PADDED);
  });

  it('is an empty box with no margins by default (default_theme.cpp:1186)', () => {
    expect(richTextLabelStyleBox(label()).contentMargin).toEqual({ left: 0, top: 0, right: 0, bottom: 0 });
  });

  it('throws for a node whose theme items lack the box', () => {
    expect(() => richTextLabelStyleBox({ ...label(), styleBoxes: {} })).toThrow(/"normal"/);
  });
});

describe('richTextLabelTextRect', () => {
  it('starts at the offset of the box and loses its minimum size', () => {
    expect(richTextLabelTextRect(PADDED, { w: 140, h: 80 })).toEqual({ x: 10, y: 12, w: 116, h: 63 });
  });

  it('is the whole control for a box with no margins', () => {
    const rect = richTextLabelTextRect(flatStyleBox(BLACK), { w: 140, h: 80 });
    expect(rect).toEqual({ x: 0, y: 0, w: 140, h: 80 });
  });

  it('goes negative in a control smaller than the margins', () => {
    expect(richTextLabelTextRect(PADDED, { w: 10, h: 10 })).toEqual({ x: 10, y: 12, w: -14, h: -7 });
  });
});

describe('richTextWrapWidthPx', () => {
  const textRect = { x: 0, y: 0, w: 116.75, h: 63 };

  it('truncates to the int width a line takes (rich_text_label.h:672)', () => {
    expect(richTextWrapWidthPx(textRect, 0)).toBe(116);
  });

  it('leaves out the scroll bar beside the text (rich_text_label.cpp:3963)', () => {
    expect(richTextWrapWidthPx(textRect, 8)).toBe(108);
  });

  it('truncates towards zero for a bar wider than the text rect', () => {
    expect(richTextWrapWidthPx({ ...textRect, w: 5.25 }, 8)).toBe(-2);
  });
});
