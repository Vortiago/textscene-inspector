---
type: TextEdit
category: 2D
status: unreviewed
fixture: unit-text-edit.tscn
# image: unit-text-edit
renders_as: a multi-line text box
---

# TextEdit

TextEdit is the multi-line text editor Control that CodeEdit builds on. The previewer
draws its `normal`/`read_only` StyleBox, every buffer line shaped and wrapped per
`wrap_mode`/`autowrap_mode`/`indent_wrapped_lines`, `highlight_current_line`'s row band,
and the `draw_tabs`/`draw_spaces` control-character glyphs. With `minimap_draw` it draws the minimap.
While the buffer is empty it draws `placeholder_text`. It is a still frame with no
selection or IME (input method editor) state. The one caret a still frame can carry is
the `caret_draw_when_editable_disabled` one, which draws without focus.
`self_modulate` tints the `normal` box and the focus box (`text_edit.cpp:915,949`). The text, gutters, caret, minimap and both scroll bars draw without it. They sit on the child item `text_ci` or are child Controls (`text_edit.cpp:9284-9292`).

Each script run shapes apart, as Godot's `ScriptIterator` splits the text (`text_server_adv.cpp:7346-7352`), so kerning and the
rounding remainder stop where the script changes. An unassigned code point that no font has takes no advance.

## Linting

<!-- lint:begin TextEdit -->
Strict parsing format-checks these `TextEdit` properties, plus 53 inherited from Control, 16 inherited from CanvasItem, 10 inherited from Node. A malformed value is always an **error**; a value that is merely outside a bound is an error only where Godot's setter refuses it, and a **warning** where only the property's inspector hint states the bound (ADR-0032).

| Property | Accepts | Out of range |
| --- | --- | --- |
| `autowrap_mode` | enum 1-3 (AUTOWRAP_ARBITRARY/AUTOWRAP_WORD/AUTOWRAP_WORD_SMART) | warning |
| `backspace_deletes_composite_character_enabled` | true or false |  |
| `caret_blink` | true or false |  |
| `caret_blink_interval` | float 0.1-10 | error at or below 0, warning below 0.1, warning above 10 |
| `caret_draw_when_editable_disabled` | true or false |  |
| `caret_mid_grapheme` | true or false |  |
| `caret_move_on_right_click` | true or false |  |
| `caret_multiple` | true or false |  |
| `caret_type` | enum 0-1 (CARET_TYPE_LINE/CARET_TYPE_BLOCK) | warning |
| `context_menu_enabled` | true or false |  |
| `custom_word_separators` | quoted string, or the &"…" StringName or NodePath("…") it converts |  |
| `deselect_on_focus_loss_enabled` | true or false |  |
| `drag_and_drop_selection_enabled` | true or false |  |
| `draw_control_chars` | true or false |  |
| `draw_spaces` | true or false |  |
| `draw_tabs` | true or false |  |
| `editable` | true or false |  |
| `emoji_menu_enabled` | true or false |  |
| `empty_selection_clipboard_enabled` | true or false |  |
| `highlight_all_occurrences` | true or false |  |
| `highlight_current_line` | true or false |  |
| `indent_wrapped_lines` | true or false |  |
| `language` | quoted string, or the &"…" StringName or NodePath("…") it converts |  |
| `middle_mouse_paste_enabled` | true or false |  |
| `minimap_draw` | true or false |  |
| `minimap_width` | integer |  |
| `placeholder_text` | quoted string, or the &"…" StringName or NodePath("…") it converts |  |
| `scroll_fit_content_height` | true or false |  |
| `scroll_fit_content_width` | true or false |  |
| `scroll_horizontal` | integer >= 0 | error below |
| `scroll_past_end_of_file` | true or false |  |
| `scroll_smooth` | true or false |  |
| `scroll_v_scroll_speed` | float >= 1 | error below |
| `scroll_vertical` | float >= 0 | error below |
| `selecting_enabled` | true or false |  |
| `shortcut_keys_enabled` | true or false |  |
| `structured_text_bidi_override` | enum 0-6 (STRUCTURED_TEXT_DEFAULT/STRUCTURED_TEXT_URI/STRUCTURED_TEXT_FILE/STRUCTURED_TEXT_EMAIL/STRUCTURED_TEXT_LIST/STRUCTURED_TEXT_GDSCRIPT/STRUCTURED_TEXT_CUSTOM) | warning |
| `structured_text_bidi_override_options` | Array literal ([...] or Array[T]([...])) |  |
| `syntax_highlighter` | null, SubResource("id"), ExtResource("id") or Resource("path") |  |
| `tab_input_mode` | true or false |  |
| `text` | quoted string, or the &"…" StringName or NodePath("…") it converts |  |
| `text_direction` | enum 0-3 (TEXT_DIRECTION_AUTO/TEXT_DIRECTION_LTR/TEXT_DIRECTION_RTL/TEXT_DIRECTION_INHERITED) | error below -1, warning below 0, error above 3 |
| `use_custom_word_separators` | true or false |  |
| `use_default_word_separators` | true or false |  |
| `virtual_keyboard_enabled` | true or false |  |
| `virtual_keyboard_show_on_focus` | true or false |  |
| `wrap_mode` | enum 0-1 (LINE_WRAPPING_NONE/LINE_WRAPPING_BOUNDARY) | warning |

| Rule | Reports | Severity |
| --- | --- | --- |
| `binary-resource-reference` (all nodes) | `binary-resource-reference` | info |
| `valid-canvasitem-clip-ancestry` (type-family match) | `canvasitem-ancestor-clips-children` | warning |
|  | `canvasitem-ancestor-is-canvasgroup` | warning |
| `valid-control-properties` (type-family match) | `control-tooltip-ignored-by-mouse-filter` | warning |
|  | `control-property-order` | warning |
<!-- lint:end -->

`linterParser.ts` format-checks all of TextEdit's own members. The registered lenient
parser reads what a static frame shows: `text`,
`placeholder_text`, `editable`, `wrap_mode`, `autowrap_mode`, `draw_tabs`,
`draw_spaces`, `highlight_current_line`, `scroll_fit_content_width`,
`scroll_fit_content_height`, `minimap_draw`, `minimap_width` and `syntax_highlighter`.
A malformed `wrap_mode`/`autowrap_mode`/`minimap_width` reads as unset
(NONE/WORD_SMART/80). A malformed boolean reads as `false`. The strict linter parses
`scroll_horizontal`/`scroll_vertical`, but the previewer never reads them. The first
draw forces both back to `(0, 0)`, since caret 0 always sits at (line 0, column 0) and
nothing in a `.tscn` can move it (`nativeSolver.ts`'s own doc has the full trace).

`syntax_highlighter` resolves in this node's own scope
(`useNodeReference` over `solveNode.resources`, never
`useSceneResources()`). A `CodeHighlighter` sub-resource or `.tres` decodes
through `resources/styles/codehighlighter/`, and its `_get_line_syntax_highlighting_impl`
line scanner (`highlight.ts`) colours every buffer line, one `<TextRun>` per
colour run. The plain colour is the theme `font_color` whatever `editable` says, and a read-only node caps
each colour's alpha at `font_readonly_color`'s (`syntax_highlighter.cpp:421`, `text_edit.cpp:1666-1668`).
Anything else the property can name (absent, unresolved, or a custom
`SyntaxHighlighter` script) paints at the plain `font_color`.

`placeholder_text` replaces an empty buffer (`text_edit.cpp:3377-3379`) as one paragraph
that breaks at its own newlines and at the wrap width. It paints at
`font_placeholder_color` whatever `editable` says, past any `syntax_highlighter`, and takes
the node's direction and language but never `structured_text_bidi_override`
(`text_edit.cpp:3348-3351`). `fit_content_*` measures its rows and widest row.

The two scroll bars draw over the text, at value 0 (`text_edit.cpp:8587-8656`). The vertical bar shows when the
rows of the buffer, wrapped rows counted, outnumber the visible rows and `scroll_fit_content_height` is off.
The horizontal bar shows when the widest row, with the gutters and the minimap, is wider than the box less the
style margins. A horizontal bar lowers the visible rows by its own height. `scroll_past_end_of_file` adds the
visible rows less one to the vertical range. A vertical bar narrows the wrap width by its own width
(`:8541-8543`), so a line can wrap only because the bar shows. Under a right-to-left layout both bars mirror
whole: the vertical bar sits at the left edge and the horizontal bar starts after it. The minimap counts its
width in the wrap width and the horizontal range. The previewer paints the bars with the same tint as the panel.

`minimap_draw` paints the minimap in the strip `minimap_width` wide that follows the text band, from line 0 at
scroll 0 (`text_edit.cpp:1129-1312`). The view rectangle takes the caret colour at 0.1 alpha. Each buffer row is
a 2 px high bar per character on a 3 px pitch. A space leaves one column blank and a tab runs to the next stop.
A `highlight_current_line` row gets its band, and a highlighted colour draws at 0.6 alpha. Under a right-to-left
layout the strip sits at the left edge.

Each row top and each baseline is a whole pixel. Godot truncates the style margin, half the line spacing, the centring of
the text and its ascent into its `int ofs_y` (`text_edit.cpp:1376-1378,1626,1631`).

A row wider than the text band drops each glyph whose advance box crosses `xmargin_beg` or
`xmargin_end`. The glyph goes whole, not clipped. The walk stops at the end margin
(`text_edit.cpp:1724-1738`), so a `draw_tabs` icon past that glyph is not drawn.

A `draw_tabs` or `draw_spaces` icon centres on the text height of its row, without the line spacing. A tab icon
starts at the pen of its tab, and a space icon centres on its advance (`text_edit.cpp:1713-1718`). Every whitespace
character takes the space icon, and a tab takes it too while `draw_tabs` is off.

`indent_size` (`CodeEdit` only, `set_tab_size`) re-aligns every tab glyph to a
repeating stop `indent_size` space-widths wide (`nativeSolver.ts`'s
`textEditTabStopsPx`). A bare `TextEdit` has no `.tscn` property for it and
always shapes at the class default of 4. The `spacing_space` of a `FontVariation` widens each
space of the stop (`text_edit.cpp:351`).

## Known limitations

- **Not drawn** The selection, IME composition, brace-match underline, word-highlight box and
  search-result box, which need state a `.tscn` cannot carry.
- **Not drawn** The minimap's hover and drag alpha (:1153-1160), which need pointer state a `.tscn` cannot carry.
- **Approximated** The rows of an `indent_wrapped_lines` line in a narrow band break at other words than Godot's.
- **Approximated** A wrapped row under a right-to-left layout sits about one space width too far right.
- **Approximated** Above 20 px a tab stop keeps the unrounded space advance, where Godot
  rounds it to a whole pixel (`text_server_adv.cpp:3282-3283`).
- **Approximated** A line wraps beside the scroll bar its wrapping shows, where Godot ignores the bar
  until the TextEdit draws a second time (`text_edit.cpp:8536-8584`).
- **Not drawn** The right-to-left mouse mirror (text_edit.cpp:2241,2516,4956), hit tests
  (:5024,8213-8215), empty-line caret (:1781) and end-of-line selection rect (:1517),
  which need pointer, caret or selection state.
- **Not drawn** The per-line background rect (:1396-1400) and the minimap's copy of it (:1231-1236): a
  `.tscn` sets no line background colour.
