import { describe, expect, it } from 'vitest';
import { AutowrapMode } from '../../../../godot/text/textServerEnums';
import { splitLayout } from './splitLayout';
import { shapeText } from './textLayout';

const LAYOUT = shapeText('aBc\nDe', {
  fontSizePx: 16,
  boxWidthPx: 0,
  autowrapMode: AutowrapMode.AUTOWRAP_OFF,
  lineSpacingPx: 0,
});

const charsByLine = ({ lines }: typeof LAYOUT) =>
  lines.map(({ glyphs }) => glyphs.map(({ char }) => char).join(''));

describe('splitLayout', () => {
  it('gives each group its glyphs on their lines, in the order the groups first come', () => {
    const groups = splitLayout(LAYOUT, ({ char }) =>
      char === '\n' ? undefined : char === char.toUpperCase()
    );
    expect([...groups].map(([group, layout]) => [group, charsByLine(layout)])).toEqual([
      [false, ['ac', 'e']],
      [true, ['B', 'D']],
    ]);
  });

  it('keeps the place of each glyph and the extents of each line', () => {
    const [, upper] = [...splitLayout(LAYOUT, ({ char }) => char === 'B').values()];
    const [line] = LAYOUT.lines;
    const b = line!.glyphs.find(({ char }) => char === 'B');
    expect(upper!.lines[0]).toEqual({ ...line, glyphs: [b] });
  });

  it('is empty where no glyph has a group', () => {
    expect(splitLayout(LAYOUT, () => undefined).size).toBe(0);
  });
});
