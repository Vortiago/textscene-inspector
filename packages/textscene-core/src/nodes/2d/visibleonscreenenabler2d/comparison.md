---
type: VisibleOnScreenEnabler2D
category: 2D
status: limitation
fixture: unit-visible-on-screen-enabler-2d.tscn
# image: unit-visible-on-screen-enabler-2d
visual: false
renders_as: a toggle-gated translucent rect
---

# VisibleOnScreenEnabler2D

Switches another node's `process_mode` on and off as its `rect` enters and leaves the screen. It draws nothing at runtime. Godot's editor fills the rect, as for its base class, and the previewer draws the same fill.

## Editor rect

The class inherits the drawing of VisibleOnScreenNotifier2D: a fill of `rect` in `Color(1, 0.5, 1, 0.2)` while `show_rect` is on. The sheet of that class describes it. The scene `unit-visible-on-screen-overlay-2d.tscn` draws one.

## Linting

<!-- lint:begin VisibleOnScreenEnabler2D -->
Strict parsing format-checks these `VisibleOnScreenEnabler2D` properties, plus 2 inherited from VisibleOnScreenNotifier2D, 12 inherited from Node2D, 16 inherited from CanvasItem, 10 inherited from Node. A malformed value is always an **error**; a value that is merely outside a bound is an error only where Godot's setter refuses it, and a **warning** where only the property's inspector hint states the bound (ADR-0032).

| Property | Accepts | Out of range |
| --- | --- | --- |
| `enable_mode` | enum 0-2 (ENABLE_MODE_INHERIT/ENABLE_MODE_ALWAYS/ENABLE_MODE_WHEN_PAUSED) | warning |
| `enable_node_path` | NodePath("path/to/node") |  |

| Rule | Reports | Severity |
| --- | --- | --- |
| `binary-resource-reference` (all nodes) | `binary-resource-reference` | info |
| `valid-canvasitem-clip-ancestry` (type-family match) | `canvasitem-ancestor-clips-children` | warning |
|  | `canvasitem-ancestor-is-canvasgroup` | warning |
<!-- lint:end -->

The lenient parser is that of VisibleOnScreenNotifier2D, which reads `rect` and `show_rect`. A malformed `enable_mode` stays as written in `rawProperties`, so the inspector shows it, and only strict reports it.

## Known limitations

- **Editor only** The rect draws only while the Gizmos toggle is on, which a capture keeps off.
