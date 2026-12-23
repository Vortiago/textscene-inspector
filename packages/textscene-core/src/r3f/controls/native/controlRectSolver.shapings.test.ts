import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LABEL_PARAGRAPH_TERMINATOR } from '../../../godot/scene/label';
import { resolveParagraphBidi } from './text/bidi';
import { solvedRects } from './testing/solvedRects';

vi.mock('./text/bidi', { spy: true });

beforeEach(() => {
  vi.mocked(resolveParagraphBidi).mockClear();
});

/** A column that solves in several passes, which give a wrapping text widths of their own. */
const COLUMN = `[node name="Root" type="Control"]

[node name="Scroll" type="ScrollContainer" parent="."]
layout_mode = 0
offset_right = 200.0
offset_bottom = 100.0
horizontal_scroll_mode = 0

[node name="Box" type="VBoxContainer" parent="Scroll"]
layout_mode = 2
size_flags_horizontal = 3

[node name="Wrapped" type="Label" parent="Scroll/Box"]
layout_mode = 2
text = "a line that wraps beside it"
autowrap_mode = 3
`;

/** How often the solve of a `type` with `lines` in the column shapes each text. */
function shapingsOf(type: string, lines: string): Record<string, number> {
  solvedRects(`${COLUMN}
[node name="N" type="${type}" parent="Scroll/Box"]
layout_mode = 2
${lines}
`);
  const shapings: Record<string, number> = {};
  for (const [text] of vi.mocked(resolveParagraphBidi).mock.calls) {
    const source = text.replace(LABEL_PARAGRAPH_TERMINATOR, '');
    shapings[source] = (shapings[source] ?? 0) + 1;
  }
  return shapings;
}

const TEXT = 'text = "some words to wrap in the column"';

describe('a solve shapes a text once', () => {
  it.each([
    ['Label', TEXT],
    ['Label', `${TEXT}\nautowrap_mode = 3`],
    ['Label', `${TEXT}\nautowrap_mode = 3\ntheme_override_font_sizes/font_size = 20`],
    ['RichTextLabel', `${TEXT}\nfit_content = true`],
    ['TextEdit', `${TEXT}\nscroll_fit_content_height = true\nwrap_mode = 1`],
    [
      'CodeEdit',
      `${TEXT}\nscroll_fit_content_height = true\nwrap_mode = 1\ngutters_draw_line_numbers = true`,
    ],
    ['LineEdit', TEXT],
    ['Button', TEXT],
    ['Button', `${TEXT}\nautowrap_mode = 3`],
    ['CheckBox', TEXT],
    ['LinkButton', TEXT],
    ['FoldableContainer', 'title = "some words to wrap in the column"'],
    ['OptionButton', 'item_count = 2\npopup/item_0/text = "first"\npopup/item_1/text = "second"'],
    ['TabBar', 'tab_count = 2\ntab_0/title = "first"\ntab_1/title = "second"'],
    ['ItemList', 'auto_height = true\nitem_count = 2\nitem_0/text = "first"\nitem_1/text = "second"'],
    ['ProgressBar', 'value = 5.0'],
    ['SpinBox', 'value = 5.0'],
  ])('of a %s with %s', (type, lines) => {
    const shapings = shapingsOf(type, lines);
    expect(Object.keys(shapings).length).toBeGreaterThan(1);
    expect(shapings).toEqual(Object.fromEntries(Object.keys(shapings).map((text) => [text, 1])));
  });
});
