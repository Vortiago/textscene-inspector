---
type: VisibleOnScreenNotifier2D
category: 2D
status: limitation
fixture: unit-visible-on-screen-notifier-2d.tscn
# image: unit-visible-on-screen-notifier-2d
visual: false
renders_as: a toggle-gated translucent rect
---

# VisibleOnScreenNotifier2D

Emits `screen_entered` and `screen_exited` as its `rect` enters and leaves the screen. It draws nothing at runtime. Godot's editor fills the rect, and the previewer draws the same fill as the node's own pixels.

## Editor rect

With `show_rect` on, the node fills `rect` with `Color(1, 0.5, 1, 0.2)` and draws no outline (`visible_on_screen_notifier_2d.cpp:111-115`). A negative size fills the same area as its absolute rect. The fill is a draw of the canvas item, so it takes the node's `modulate`, `self_modulate`, `z_index` and lights, and its children draw over it. The selection does not change it. The scene `unit-visible-on-screen-overlay-2d.tscn` draws rects of several sizes and tints.

`rect` is also the selection box while `show_rect` is on (`visible_on_screen_notifier_2d.cpp:52-58`).

## Linting

<!-- lint:begin VisibleOnScreenNotifier2D -->
Strict parsing format-checks these `VisibleOnScreenNotifier2D` properties, plus 12 inherited from Node2D, 16 inherited from CanvasItem, 10 inherited from Node. A malformed value is always an **error**; a value that is merely outside a bound is an error only where Godot's setter refuses it, and a **warning** where only the property's inspector hint states the bound (ADR-0032).

| Property | Accepts | Out of range |
| --- | --- | --- |
| `rect` | Rect2(x, y, w, h), or the Rect2i spelling Godot converts |  |
| `show_rect` | true or false |  |

| Rule | Reports | Severity |
| --- | --- | --- |
| `binary-resource-reference` (all nodes) | `binary-resource-reference` | info |
| `valid-canvasitem-clip-ancestry` (type-family match) | `canvasitem-ancestor-clips-children` | warning |
|  | `canvasitem-ancestor-is-canvasgroup` | warning |
<!-- lint:end -->

The lenient parser reads `rect` and `show_rect`, and a malformed value falls back to the default with a warning.

## Known limitations

- **Editor only** The rect draws only while the Gizmos toggle is on, which a capture keeps off.
