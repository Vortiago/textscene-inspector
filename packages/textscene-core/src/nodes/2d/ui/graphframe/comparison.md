---
type: GraphFrame
category: 2D
status: unreviewed
fixture: unit-graph-frame.tscn
# image: unit-graph-frame
renders_as: a titled frame around its own content rect
---

# GraphFrame

GraphFrame is a GraphElement that groups and auto-resizes around other elements inside a
GraphEdit. The previewer draws its panel/titlebar StyleBoxes (tint-substituted when
`tint_color_enabled`) and the resize handle in `resizer_color` (`graph_frame.cpp:137`) when `resizable` is set and
`autoshrink_enabled` is not.
A StyleBoxTexture panel draws only while `tint_color_enabled` is set. A StyleBoxLine or StyleBoxEmpty
panel draws no body (`graph_frame.cpp:113-127`).
The title is a built Label, `title_label`, centred in the internal HBoxContainer `titlebar_hbox` (`graph_frame.cpp:150-154,348-360`).
Its variation is `GraphFrameTitleLabel`.
The Label solver and painter size and draw it.
So a Theme that sets `font_color` or the `normal` StyleBox on Label colours and boxes the title. It draws the frame at its authored `size`/`position_offset`.
That is the rect a freshly loaded scene shows. `attach_graph_element_to_frame` is a
runtime call with no `.tscn` surface, so no auto-resize runs before a script calls it.
Inside a GraphEdit it draws at the GraphEdit's `zoom` and behind the connections, in reverse
scene order against the other frames (`graph_edit.cpp:712-717`).
`self_modulate` tints the panel, the title bar box and the resizer. The title text is a child Label and draws without it (`graph_frame.cpp:351-357`).

## Linting

<!-- lint:begin GraphFrame -->
Strict parsing format-checks these `GraphFrame` properties, plus 6 inherited from GraphElement, 53 inherited from Control, 16 inherited from CanvasItem, 10 inherited from Node. A malformed value is always an **error**; a value that is merely outside a bound is an error only where Godot's setter refuses it, and a **warning** where only the property's inspector hint states the bound (ADR-0032).

| Property | Accepts | Out of range |
| --- | --- | --- |
| `autoshrink_enabled` | true or false |  |
| `autoshrink_margin` | integer 0-128 | warning |
| `drag_margin` | integer 0-128 | warning |
| `tint_color` | Color(r, g, b, a), or the colour string or int it converts |  |
| `tint_color_enabled` | true or false |  |
| `title` | quoted string, or the &"…" StringName or NodePath("…") it converts |  |

| Rule | Reports | Severity |
| --- | --- | --- |
| `binary-resource-reference` (all nodes) | `binary-resource-reference` | info |
| `valid-canvasitem-clip-ancestry` (type-family match) | `canvasitem-ancestor-clips-children` | warning |
|  | `canvasitem-ancestor-is-canvasgroup` | warning |
| `valid-control-properties` (type-family match) | `control-tooltip-ignored-by-mouse-filter` | warning |
|  | `control-property-order` | warning |
| `valid-graph-element-selection` (type-family match) | `graph-element-selected-not-selectable` | error |
<!-- lint:end -->

The lenient parser reads `title`, `autoshrink_enabled`, `autoshrink_margin`,
`drag_margin`, `tint_color_enabled` and `tint_color` the same way the strict one does.
An out-of-range `autoshrink_margin` or `drag_margin` still applies as parsed, since both
are warnings, not errors, in the linter. A malformed `tint_color` resolves to
`undefined` and falls back to `Color(0.3, 0.3, 0.3, 0.75)` at draw time.
