---
type: SpinBox
category: 2D
status: unreviewed
fixture: unit-spin-box.tscn
# image: unit-spin-box
renders_as: an internal LineEdit field plus two arrow stepper icons
---

# SpinBox

SpinBox is a numeric text input over a Range, with prefix, suffix and arrow-button
stepping. The field is an internal LineEdit of the `SpinBoxInnerLineEdit` variation (`spin_box.cpp:724-731`),
which the LineEdit solver sizes and the LineEdit painter draws. It shows the formatted value (`value`
snapped to `step`, wrapped in `prefix`/`suffix`). The SpinBox painter draws the up/down arrow icons. A
disabled button draws `up_disabled` or `down_disabled`. An `updown` icon with a size replaces both arrows,
centred on the full height and without their modulate (`spin_box.cpp:489-494`).
A Theme entry of `SpinBoxInnerLineEdit` reaches the field only when a Theme declares the variation's
base type, as for any variation (`theme_owner.cpp:201`).
An arrow is dimmed once the value sits at its bound without `allow_greater`/
`allow_lesser`, and both are dimmed once `editable` is false. While `localize_numeral_system` is true, its
default, the value is written in the digits of the project locale. The prefix and suffix stay as written
(`spin_box.cpp:91-93`).
The field shapes its text as an AUTO-direction LineEdit with the project locale. Under a right-to-left
locale, a prefix, a suffix or a minus sign lands on the side Godot gives it, even beneath an LTR root
(`line_edit.cpp:3103-3112`). The `spin-box-direction` golden shows a prefix, a prefixed negative value
and a suffix.
The theme constants `buttons_width` and `field_and_buttons_separation` set the width of the buttons and of
their gap to the field. The widest of the nine icons, the hover and pressed ones included, is the least width
of a button, unless `set_min_buttons_width_from_icons` is 0 (`spin_box.cpp:413-427`). `buttons_vertical_separation` opens a gap between the buttons, which
`up_down_buttons_separator` fills (`spin_box.cpp:382-411,481`).
The default-theme icons are Godot's own ThorVG rasters at theme scale 1, so their anti-aliased edges match. At another `gui/theme/default_theme_scale` the icons and the minimum size scale together. The browser rasters the scaled SVG, so the edge pixels differ by a rim.
`self_modulate` tints the arrows and their boxes. The field and its number are a child LineEdit and draw without it (`spin_box.cpp:431`, `line_edit.cpp:726`).

## Linting

<!-- lint:begin SpinBox -->
Strict parsing format-checks these `SpinBox` properties, plus 9 inherited from Range, 53 inherited from Control, 16 inherited from CanvasItem, 10 inherited from Node. A malformed value is always an **error**; a value that is merely outside a bound is an error only where Godot's setter refuses it, and a **warning** where only the property's inspector hint states the bound (ADR-0032).

| Property | Accepts | Out of range |
| --- | --- | --- |
| `alignment` | enum 0-3 (HORIZONTAL_ALIGNMENT_LEFT/HORIZONTAL_ALIGNMENT_CENTER/HORIZONTAL_ALIGNMENT_RIGHT/HORIZONTAL_ALIGNMENT_FILL) | error |
| `custom_arrow_round` | true or false |  |
| `custom_arrow_step` | float >= 0 | warning below |
| `editable` | true or false |  |
| `prefix` | quoted string, or the &"…" StringName or NodePath("…") it converts |  |
| `select_all_on_focus` | true or false |  |
| `suffix` | quoted string, or the &"…" StringName or NodePath("…") it converts |  |
| `update_on_text_changed` | true or false |  |

| Rule | Reports | Severity |
| --- | --- | --- |
| `binary-resource-reference` (all nodes) | `binary-resource-reference` | info |
| `valid-canvasitem-clip-ancestry` (type-family match) | `canvasitem-ancestor-clips-children` | warning |
|  | `canvasitem-ancestor-is-canvasgroup` | warning |
| `valid-control-properties` (type-family match) | `control-tooltip-ignored-by-mouse-filter` | warning |
|  | `control-property-order` | warning |
| `valid-range-bounds` (type-family match) | `range-max-below-min` | error |
|  | `range-exp-edit-negative-min` | warning |
<!-- lint:end -->

The lenient parser reads every property in the table above (plus the inherited `Range`
keys `value`/`min_value`/`max_value`/`step`/`page`/`exp_edit`/`rounded`/`allow_greater`/
`allow_lesser`), so a malformed one is absent from the parsed node.

## Known limitations

- **Not drawn** Hover, pressed and drag draw states for either arrow button: a static
  preview reaches none of them.
