---
type: BackBufferCopy
category: 2D
status: done
fixture: unit-back-buffer-copy-rect.tscn
image: unit-back-buffer-copy-rect
renders_as: nothing of its own, the screen readers after it read its copy
---

# BackBufferCopy

BackBufferCopy copies the canvas drawn so far into the back buffer, at its place in the draw
order. Each later `hint_screen_texture` read of the canvas reads that copy, and makes no copy of its
own (`renderer_canvas_render_rd.cpp:762-891`). It draws nothing of its own, and its children show
as under a Node2D.

`copy_mode` Rect copies `rect` as target pixels. Godot reads the rect as the node sets it: the
node's transform and the canvas transform do not move it (`renderer_canvas_render_rd.cpp:768`).
Viewport, or a zero rect, copies the whole target. Disabled copies nothing. A hidden
BackBufferCopy copies nothing, and one inside a CanvasGroup or a clip owner copies nothing either.
The `back-buffer-copy-rect` golden pins this.

## Linting

<!-- lint:begin BackBufferCopy -->

Strict parsing format-checks these `BackBufferCopy` properties, plus 12 inherited from Node2D, 16 inherited from CanvasItem, 10 inherited from Node. A malformed value is always an **error**; a value that is merely outside a bound is an error only where Godot's setter refuses it, and a **warning** where only the property's inspector hint states the bound (ADR-0032).

| Property    | Accepts                                                  | Out of range |
| ----------- | -------------------------------------------------------- | ------------ |
| `copy_mode` | enum 0-2 (Disabled/Rect/Viewport)                        | warning      |
| `rect`      | Rect2(x, y, w, h), or the Rect2i spelling Godot converts |              |

| Rule                                                 | Reports                              | Severity |
| ---------------------------------------------------- | ------------------------------------ | -------- |
| `binary-resource-reference` (all nodes)              | `binary-resource-reference`          | info     |
| `valid-canvasitem-clip-ancestry` (type-family match) | `canvasitem-ancestor-clips-children` | warning  |
|                                                      | `canvasitem-ancestor-is-canvasgroup` | warning  |

<!-- lint:end -->

The lenient parser reads `copy_mode` and `rect` at Godot's defaults, Rect and
`Rect2(-100, -100, 200, 200)` (`back_buffer_copy.h:46-47`).
