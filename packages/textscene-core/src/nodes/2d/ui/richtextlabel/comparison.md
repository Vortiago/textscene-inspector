---
type: RichTextLabel
category: 2D
status: limitation
fixture: unit-rich-text-label.tscn
image: unit-rich-text-label
renders_as: a run of shaped text with per-span styling
---

# RichTextLabel

RichTextLabel lays out a run of rich text. With `bbcode_enabled` the previewer styles a
subset of BBCode inline (ADR-0003).

A `normal` StyleBox, from an override or a Theme, draws under the text over the whole control
(`rich_text_label.cpp:2561`). Its margins inset the text rect, where the lines wrap and align (`:158-160`), and add to the
minimum size (`:8037-8046`). A `focus` StyleBox draws only on the control that has the focus (`:2563`), so the previewer
never draws it.

Each `\n` ends a paragraph (`rich_text_label.cpp:4016-4053`). Under FILL, from `horizontal_alignment` or a
`[fill]` tag, the previewer fits the lines of each paragraph to the text rect by `justification_flags`
(`text_paragraph.cpp:234-292`). The default flags, 163, skip the last line of a paragraph and fit a
single-line paragraph (`rich_text_label.h:582`). The fit width is the text rect's width truncated to a whole
pixel (`rich_text_label.h:672`).
The pen of a line sums its advances in 32-bit float from the line's offset, across its style runs
(`rich_text_label.cpp:1155,1508`). So a glyph near a quarter pixel picks the same raster as in Godot (`text_server_adv.cpp:4024`).

A `[p]` tag reads `jst` or `justification_flags`, and `tab_stops`, for its own paragraph (`rich_text_label.cpp:5758-5789`). A bare
`[p]` has the header flags and no tab stops, so its tabs use `tab_size` (`rich_text_label.h:849`). A `[p]` with other options,
and each alignment tag, takes the node's flags and stops. A tab that no stop aligns has no width.
A line takes its alignment, direction, flags and stops from the paragraph tags around its first item
(`:476,587,598-599,756`). So `[b][center]x[/center][/b]` stays at the left, because `[b]` is that item.

An `[img]` with an empty path, a file that does not load or a texture that is zero on a side adds no item
(`:4210-4212,6034-6035`). It takes no space, whatever size it authors, and the next tag or character can be the first
item of the line. The previewer lays a label out the same way while an image still loads.

`[hr]` draws the theme's 2 x 2 white `horizontal_rule` icon (`add_hr`, `:4159-4199`), at `width` (90 percent),
`height` (2 px), `color` and `align`. A percent size truncates to whole pixels (`rich_text_label.h:741`). The text after the tag
shares the rule's line. A line with no text, object or list item has no height, but it still counts as a line.
`vertical_alignment` FILL spreads its gap over that line (`:1643-1648`). An empty colour, font, underline or strikethrough
before a `[p]` adds no line (`_find_layout_subitem`, `:3712-3727`).

`[indent]`, `[ul]` and `[ol]` inset each line they hold by `tab_size` spaces of the font around them
(`_find_margin`, `rich_text_label.cpp:3407-3460`). The `spacing_space` of a `FontVariation` widens each of those
spaces, and each space of a `tab_size` tab stop (`:481,3434,3453`). A `[ul]` or `[ol]` line also draws a marker. The marker is
the `bullet` option or `•` for `[ul]`, and for `[ol]` the number in the `type` option (`1`, `a`, `A`, `i`, `I`).
It takes the font of the item and the outermost colour of the item. It sits right-aligned in the inset, which
is as wide as the widest marker of the list (`:242-372,1017-1039`). A nested `[ol]` writes the outer number
first, as `1.a.`, and a bullet ends the number (`:242-270`). While `localize_numeral_system` is true, its
default (`control.h:293`), an `[ol]` writes each plain number in the digits of the line's language. That
language is the innermost `[lang]` or `[p]` language around the first item of the line, else `language`, else the
locale (`:255-258,364,3543-3558`, `TranslationServer::format_number`). A language with no number system keeps the ASCII
digits. A letter or roman numeral keeps its letters. A list ends its last item with a newline, and an empty
list holds one empty item (`:5326-5345,5415-5424`).

While `clip_contents` is true, its default for this node (`rich_text_label.cpp:8225`), the control's own rect
clips every glyph, image and underline (`control.cpp:3948`). `fit_content` grows the control to its text, so
nothing is cut.

`line_separation` follows each line and `paragraph_separation` each paragraph, the last ones included
(`rich_text_label.h:195-197`). A negative `line_separation` leaves both out after the last line in the height that
`fit_content` and `vertical_alignment` read. The scroll range counts them always (`rich_text_label.cpp:555,2606-2612,7498-7503`).

With `scroll_active` true, text taller than the control shows the vertical scrollbar over the right edge of
the control. The text wraps beside the bar (`rich_text_label.cpp:3801-3830`). A right-to-left layout mirrors
the bar to the left edge and starts every line after it (`:990-996`). A page of the bar is as tall as the text rect
(`:3826`). `scroll_following` scrolls the text to its foot (`:3827-3828`). A line that starts below the text rect or ends
above the control is never drawn (`:965,973,978-981`), whether or not the control clips.

`[font_size=N]` sizes its text when N is above 0, over the size of an enclosing `[b]` or `[i]` (`rich_text_label.cpp:639-641`).
Line height and wrapping follow. `[outline_size=N]` and `[outline_color=C]` draw a ring under the glyphs, and a negative
size draws none (`:6367-6371`, `:1198-1202`). The theme's `outline_size` and `font_outline_color` are the defaults the tags
override. The ring takes the alpha of the run's colour (`:1457`).
A list marker takes the size and outline of its item (`_add_list_prefixes`, `:342-358`, `:1020-1021`). Its ring keeps
the whole alpha of the outline colour (`:1028,1036`).
The golden `rich-text-label-font-size-outline` shows each tag.

`visible_characters` and `visible_ratio` derive each other in file order, in single precision
(`rich_text_label.cpp:7401-7430,7892-7948`). Before Shaping, the default, shapes only the shown prefix
for drawing, so the paragraph the count ends in wraps again as it grows (`:668-671`). After Shaping and
the Glyphs behaviours keep the full wrap and skip glyphs (`:943-947,1466`). The glyph budget counts every
character of the text, including an edge space that a wrap trims (`:8017-8033`). An `[img]` counts only when
Godot loads its texture (`:4210`), so a ratio takes the total of the images drawn. The line a paragraph tag
ends counts no character (`:4097-4103`). A list marker draws only while its item starts at or before the budget (`:1016`).

`scroll_following_visible_characters` runs as the scene loads, before any line exists. It scrolls to
the scroll bar's default max, 100, and shows the bar over text that fits (`:2659-2667,5209-5221`).
`scroll_active` false hides the bar and keeps the scroll. `scroll_following` scrolls the same way
without the bar (`:3827-3830`).

A `[b]` run and any embolden over the bundled font draw on the canvas painter, which emboldens the
outline as FreeType does (`text_server_adv.cpp:1313-1316`, ADR-0069). The run draws nothing until the
outlines of the bundled font load.

A `FontVariation` over a variable font draws the instance that its `variation_opentype` names, as Godot sets
the axes on FreeType and HarfBuzz (`text_server_adv.cpp:1915-1950`). The glyphs fill and stroke from the outlines
at the instance. They follow the `fvar`, `avar`, `gvar` and `cvar` tables. Each advance follows `HVAR`, or the
phantom points that `gvar` moves in a font without `HVAR`. The pair kerning follows the `GPOS` `kern` feature
with its deltas at the instance. A `FontVariation` over another takes its own axis values alone (`font.cpp:3120-3131`).
The ascent, the descent and the underline stay those of the default instance, as Godot reads them before it
sets the axes (`text_server_adv.cpp:1515-1518`, `:1948`).

Each wrapped line draws whole before the next one, in the steps of `_draw_line` (`rich_text_label.cpp:968,1071`).
The outlines come first, then the images and the rules, then the glyphs of each run. An underline draws after the
last glyph over it, and over each image or rule inside its `[u]` (`:1241-1258,1567-1572`). A list marker draws before
its line (`:1018-1040`). So where a negative `line_separation` pulls a line up, its outlines and images cover the line
above it. Every line stays under the scroll bar and the children.

`[u]` draws at the largest underline position and thickness of the fonts a paragraph shapes in. These are each
span's font and each fallback tried up to the one that draws a glyph (`text_server_adv.cpp:7174-7175`, `:7189-7190`). FreeType
reads them from the `post` table of each font (`sfobjs.c:1421-1426`).
`self_modulate` tints the text, the images and the rules. The scroll bar draws without it (`rich_text_label.cpp:8208`).

Each script run shapes apart, as Godot's `ScriptIterator` splits the text (`text_server_adv.cpp:7346-7352`), so kerning and the
rounding remainder stop where the script changes. An unassigned code point that no font has takes no advance.

A list marker is a `TextLine`, so a bullet with a line break draws on one line. A CR LF reads as one LF (`rich_text_label.cpp:5320`).

## Linting

<!-- lint:begin RichTextLabel -->
Strict parsing format-checks these `RichTextLabel` properties, plus 53 inherited from Control, 16 inherited from CanvasItem, 10 inherited from Node. A malformed value is always an **error**; a value that is merely outside a bound is an error only where Godot's setter refuses it, and a **warning** where only the property's inspector hint states the bound (ADR-0032).

| Property | Accepts | Out of range |
| --- | --- | --- |
| `autowrap_mode` | enum 0-3 (AUTOWRAP_OFF/AUTOWRAP_ARBITRARY/AUTOWRAP_WORD/AUTOWRAP_WORD_SMART) | warning |
| `autowrap_trim_flags` | bit mask of BREAK_TRIM_INDENT (32) \| BREAK_TRIM_START_EDGE_SPACES (64) \| BREAK_TRIM_END_EDGE_SPACES (128) |  |
| `bbcode_enabled` | true or false |  |
| `context_menu_enabled` | true or false |  |
| `custom_effects` | Array literal ([...] or Array[RichTextEffect]([...])) |  |
| `deselect_on_focus_loss_enabled` | true or false |  |
| `drag_and_drop_selection_enabled` | true or false |  |
| `fit_content` | true or false |  |
| `hint_underlined` | true or false |  |
| `horizontal_alignment` | enum 0-3 (HORIZONTAL_ALIGNMENT_LEFT/HORIZONTAL_ALIGNMENT_CENTER/HORIZONTAL_ALIGNMENT_RIGHT/HORIZONTAL_ALIGNMENT_FILL) | error |
| `justification_flags` | bit mask of JUSTIFICATION_KASHIDA (1) \| JUSTIFICATION_WORD_BOUND (2) \| JUSTIFICATION_AFTER_LAST_TAB (8) \| JUSTIFICATION_SKIP_LAST_LINE (32) \| JUSTIFICATION_SKIP_LAST_LINE_WITH_VISIBLE_CHARS (64) \| JUSTIFICATION_DO_NOT_SKIP_SINGLE_LINE (128) |  |
| `language` | quoted string, or the &"…" StringName or NodePath("…") it converts |  |
| `meta_underlined` | true or false |  |
| `progress_bar_delay` | integer |  |
| `scroll_active` | true or false |  |
| `scroll_following` | true or false |  |
| `scroll_following_visible_characters` | true or false |  |
| `selection_enabled` | true or false |  |
| `shortcut_keys_enabled` | true or false |  |
| `structured_text_bidi_override` | enum 0-6 (STRUCTURED_TEXT_DEFAULT/STRUCTURED_TEXT_URI/STRUCTURED_TEXT_FILE/STRUCTURED_TEXT_EMAIL/STRUCTURED_TEXT_LIST/STRUCTURED_TEXT_GDSCRIPT/STRUCTURED_TEXT_CUSTOM) | warning |
| `structured_text_bidi_override_options` | Array literal ([...] or Array[T]([...])) |  |
| `tab_size` | integer 0-24 | warning |
| `tab_stops` | PackedFloat32Array(x, y, …) |  |
| `text` | quoted string, or the &"…" StringName or NodePath("…") it converts |  |
| `text_direction` | enum 0-3 (TEXT_DIRECTION_AUTO/TEXT_DIRECTION_LTR/TEXT_DIRECTION_RTL/TEXT_DIRECTION_INHERITED) | error below -1, warning below 0, error above 3 |
| `threaded` | true or false |  |
| `vertical_alignment` | enum 0-3 (VERTICAL_ALIGNMENT_TOP/VERTICAL_ALIGNMENT_CENTER/VERTICAL_ALIGNMENT_BOTTOM/VERTICAL_ALIGNMENT_FILL) | error |
| `visible_characters` | integer -1-128000 | warning |
| `visible_characters_behavior` | enum 0-4 (VC_CHARS_BEFORE_SHAPING/VC_CHARS_AFTER_SHAPING/VC_GLYPHS_AUTO/VC_GLYPHS_LTR/VC_GLYPHS_RTL) | warning |
| `visible_ratio` | float 0-1 | warning |

| Rule | Reports | Severity |
| --- | --- | --- |
| `binary-resource-reference` (all nodes) | `binary-resource-reference` | info |
| `valid-canvasitem-clip-ancestry` (type-family match) | `canvasitem-ancestor-clips-children` | warning |
|  | `canvasitem-ancestor-is-canvasgroup` | warning |
| `valid-control-properties` (type-family match) | `control-tooltip-ignored-by-mouse-filter` | warning |
|  | `control-property-order` | warning |
<!-- lint:end -->

`bbcode_enabled` and `fit_content` have no strict counterpart. Both compare the raw
string against `true`, so an absent property or any other value silently resolves to
`false`.

## Known limitations

- **Approximated** Only a subset of BBCode tags is styled, and a tag outside it renders as
  plain text.
- **Not drawn** The text shadow of `font_shadow_color`, `shadow_offset_x`, `shadow_offset_y` and
  `shadow_outline_size` (`rich_text_label.cpp:1449-1455,1477-1480`).
- **Approximated** A base drawn with marks shows or hides whole under the glyph budget, where Godot reveals each mark glyph apart.
- **Not drawn** The loading bar's right-to-left fill (:2580-2588), since the loading bar is not drawn.
