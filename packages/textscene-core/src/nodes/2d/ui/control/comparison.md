---
type: Control
category: 2D
status: done
fixture: unit-control-state.tscn
image: unit-control-state
renders_as: a full-rect layout region
---

# Control

Control is the base UI node. It draws nothing of its own. A Control directly under it
anchors against its rect. One separated from it by another node anchors against that
node instead. Where that node is not a canvas item, the Control is a canvas root. It
anchors against the viewport and draws after everything under the root it hangs in.

`top_level` makes it a canvas root wherever it sits. Nothing above it then composes onto
it: no transform, no tint, no z, no rect to anchor against and no container layout.
Visibility is the exception, since it follows the scene tree rather than the canvas
parenting. A hidden ancestor still hides a `top_level` Control, while a
non-canvas-item ancestor between them releases it again.

A Node2D below a Control stands in the canvas space of the Control. The solved transform of the Control sits between the Node2D and the parent of the Control. A hidden Control hides the Node2D.

A Control draws as a canvas item. A Light2D reaches it through `light_mask`, a CanvasModulate
tints it, and a `CanvasItemMaterial` sets its `light_mode` and `blend_mode`. With
`use_parent_material` it takes the material of its parent item: the Control above it, or the
Node2D between them. Its `z_index` adds onto its parent's z, or replaces it when `z_as_relative`
is off, as for a Node2D.

A value that a setter refuses leaves the default: `texture_filter = 7` keeps Parent, and `z_index = 5000`
keeps 0. The same holds for `texture_repeat`, `clip_children` and `layout_direction`. A refused
`grow_horizontal` or `grow_vertical` keeps the direction of the anchors preset.

With `y_sort_enabled` the Control sorts its children by y, as any canvas item does. A Control
child sorts on the origin of its canvas item: its solved position plus its pivot translation,
snapped as it draws. A Node2D child sorts on its position. Equal ys keep tree order. A y-sorted
child merges its own children into the one sort, whether it is a Control or a Node2D. A Control
child of a y-sorted Node2D sorts the same way among the Node2D's own children. A Control
inside a sorted Node2D item draws with that item.

The Control walk of a Control-only sub-viewport, and of a scene tile with a y-sorted Control root,
sorts its Control items itself. A sub-viewport that also holds 2D content sorts through the world
sort, as the root canvas does. A Node2D child of a y-sorted Control then sorts with its Control children.

`layout_direction` resolves to one answer per node. An explicit LTR or RTL answers from
the value alone. INHERITED climbs to the nearest ancestor Control or Window and steps
over every other node type. That includes a `SubViewport`, so the Controls inside one
inherit the direction of the Control that encloses the viewport. At the top of the tree
it falls back to `internationalization/rendering/root_node_layout_direction` and the
project's test locale. A right-to-left Control is mirrored inside its parent, and an
HBoxContainer also reverses its children.

## Linting

<!-- lint:begin Control -->
Strict parsing format-checks these `Control` properties, plus 16 inherited from CanvasItem, 10 inherited from Node. A malformed value is always an **error**; a value that is merely outside a bound is an error only where Godot's setter refuses it, and a **warning** where only the property's inspector hint states the bound (ADR-0032).

| Property | Accepts | Out of range |
| --- | --- | --- |
| `accessibility_controls_nodes` | Array[NodePath]([NodePath("path"), …]) or [NodePath("path") or "path", …] |  |
| `accessibility_described_by_nodes` | Array[NodePath]([NodePath("path"), …]) or [NodePath("path") or "path", …] |  |
| `accessibility_description` | quoted string, or the &"…" StringName or NodePath("…") it converts |  |
| `accessibility_flow_to_nodes` | Array[NodePath]([NodePath("path"), …]) or [NodePath("path") or "path", …] |  |
| `accessibility_labeled_by_nodes` | Array[NodePath]([NodePath("path"), …]) or [NodePath("path") or "path", …] |  |
| `accessibility_live` | enum 0-2 (OFF/POLITE/ASSERTIVE) | warning |
| `accessibility_name` | quoted string, or the &"…" StringName or NodePath("…") it converts |  |
| `anchor_bottom` | float |  |
| `anchor_left` | float |  |
| `anchor_right` | float |  |
| `anchor_top` | float |  |
| `anchors_preset` | integer -1-15 | error |
| `clip_contents` | true or false |  |
| `custom_minimum_size` | Vector2(x, y), or the Vector2i spelling Godot converts |  |
| `focus_behavior_recursive` | enum 0-2 (INHERITED/DISABLED/ENABLED) | error |
| `focus_mode` | enum 0-3 (NONE/CLICK/ALL/ACCESSIBILITY) | error |
| `focus_neighbor_bottom` | NodePath("path/to/node") |  |
| `focus_neighbor_left` | NodePath("path/to/node") |  |
| `focus_neighbor_right` | NodePath("path/to/node") |  |
| `focus_neighbor_top` | NodePath("path/to/node") |  |
| `focus_next` | NodePath("path/to/node") |  |
| `focus_previous` | NodePath("path/to/node") |  |
| `grow_horizontal` | integer 0-2 | error |
| `grow_vertical` | integer 0-2 | error |
| `layout_direction` | enum 0-4 (INHERITED/APPLICATION_LOCALE/LTR/RTL/SYSTEM_LOCALE) | error |
| `layout_mode` | integer 0-3 | warning |
| `localize_numeral_system` | true or false |  |
| `mouse_behavior_recursive` | enum 0-2 (INHERITED/DISABLED/ENABLED) | error |
| `mouse_default_cursor_shape` | enum 0-16 (ARROW/IBEAM/POINTING_HAND/CROSS/WAIT/BUSY/DRAG/CAN_DROP/FORBIDDEN/VSIZE/HSIZE/BDIAGSIZE/FDIAGSIZE/MOVE/VSPLIT/HSPLIT/HELP) | error |
| `mouse_filter` | enum 0-2 (STOP/PASS/IGNORE) | error |
| `mouse_force_pass_scroll_events` | true or false |  |
| `offset_bottom` | float |  |
| `offset_left` | float |  |
| `offset_right` | float |  |
| `offset_top` | float |  |
| `pivot_offset` | Vector2(x, y), or the Vector2i spelling Godot converts |  |
| `pivot_offset_ratio` | Vector2(x, y), or the Vector2i spelling Godot converts |  |
| `rotation` | float |  |
| `scale` | Vector2(x, y), or the Vector2i spelling Godot converts |  |
| `shortcut_context` | null or NodePath("path/to/node") |  |
| `size_flags_horizontal` | bit mask of SIZE_FILL (1) \| SIZE_EXPAND (2) \| SIZE_SHRINK_CENTER (4) \| SIZE_SHRINK_END (8) |  |
| `size_flags_stretch_ratio` | float >= 0 | warning below |
| `size_flags_vertical` | bit mask of SIZE_FILL (1) \| SIZE_EXPAND (2) \| SIZE_SHRINK_CENTER (4) \| SIZE_SHRINK_END (8) |  |
| `theme` | null, SubResource("id"), ExtResource("id") or Resource("path") |  |
| `theme_override_colors/*` | Color(r, g, b, a), or the colour string or int it converts |  |
| `theme_override_constants/*` | integer -16384-16384 | warning |
| `theme_override_font_sizes/*` | integer >= 1 | warning below |
| `theme_override_fonts/*` | null, SubResource("id"), ExtResource("id") or Resource("path") |  |
| `theme_override_icons/*` | null, SubResource("id"), ExtResource("id") or Resource("path") |  |
| `theme_override_styles/*` | null, SubResource("id"), ExtResource("id") or Resource("path") |  |
| `theme_type_variation` | quoted string or &"name" |  |
| `tooltip_auto_translate_mode` | enum 0-2 (INHERIT/ALWAYS/DISABLED) | warning |
| `tooltip_text` | quoted string, or the &"…" StringName or NodePath("…") it converts |  |

| Rule | Reports | Severity |
| --- | --- | --- |
| `binary-resource-reference` (all nodes) | `binary-resource-reference` | info |
| `valid-canvasitem-clip-ancestry` (type-family match) | `canvasitem-ancestor-clips-children` | warning |
|  | `canvasitem-ancestor-is-canvasgroup` | warning |
| `valid-control-properties` (type-family match) | `control-tooltip-ignored-by-mouse-filter` | warning |
|  | `control-property-order` | warning |
<!-- lint:end -->

Most layout and theme keys go through the `parseOptional*` family. An absent or
malformed `anchor_left`, `offset_top`, `rotation`, `scale`, `pivot_offset`,
`custom_minimum_size` or `size_flags_*` becomes `undefined` with no warning, and the
renderer applies its own default. `theme_override_styles/*` is stored unparsed.
`visible` is `true` for anything other than a value that reads as `false`.

`clip_children` clips a Control's children to its drawn pixels, as it does for a Node2D (the Node2D sheet gives the rules). The `clip-children-control` golden has a Button clip a ColorRect, and the `clip-children-control-node2d-child` golden has a ColorRect clip a Polygon2D.

## Known limitations

- **Approximated** A Control set to SYSTEM_LOCALE, or to APPLICATION_LOCALE with no
  `internationalization/locale/test`, draws left-to-right, since the scene files hold no
  machine locale.
- **Approximated** A Control below a `Window` inherits its direction from the Control
  above that Window, where Godot takes the Window's own `layout_direction`.
- **Needs runtime** The direction also drives hit-testing, keyboard and drag in TabBar,
  Tree, ItemList, the sliders and the text controls, which a frozen frame never exercises.
