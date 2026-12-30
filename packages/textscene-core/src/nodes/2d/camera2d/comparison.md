---
type: Camera2D
category: 2D
status: unreviewed
fixture: unit-sub-viewport-container-camera-2d.tscn
# image: unit-sub-viewport-container-camera-2d
renders_as: a 2D view frame with no drawn geometry
---

# Camera2D

Camera2D defines which slice of the canvas the viewport shows, and the previewer draws
no geometry for it. A sub-viewport's 2D pass frames through it, while the main 2D stage
frames the whole scene (ADR-0006). In the 2D and 3D views the Cameras tab frames the main stage
once on a Camera2D of the root viewport. It frames the camera where a RemoteTransform2D or a solved
bone above it puts it.
A Camera2D inside a SubViewport frames only that SubViewport, so those views do not list it. In the
In-game view the tab marks each viewport's current Camera2D, and a click runs `make_current`. A
Camera2D that is not enabled takes no click, since `make_current` refuses it (`camera_2d.cpp:585`).

## Linting

<!-- lint:begin Camera2D -->
Strict parsing format-checks these `Camera2D` properties, plus 12 inherited from Node2D, 16 inherited from CanvasItem, 10 inherited from Node. A malformed value is always an **error**; a value that is merely outside a bound is an error only where Godot's setter refuses it, and a **warning** where only the property's inspector hint states the bound (ADR-0032).

| Property | Accepts | Out of range |
| --- | --- | --- |
| `anchor_mode` | enum 0-1 (FIXED_TOP_LEFT/DRAG_CENTER) | warning |
| `drag_bottom_margin` | float 0-1 | warning |
| `drag_horizontal_enabled` | true or false |  |
| `drag_horizontal_offset` | float -1-1 | warning |
| `drag_left_margin` | float 0-1 | warning |
| `drag_right_margin` | float 0-1 | warning |
| `drag_top_margin` | float 0-1 | warning |
| `drag_vertical_enabled` | true or false |  |
| `drag_vertical_offset` | float -1-1 | warning |
| `editor_draw_drag_margin` | true or false |  |
| `editor_draw_limits` | true or false |  |
| `editor_draw_screen` | true or false |  |
| `enabled` | true or false |  |
| `ignore_rotation` | true or false |  |
| `limit_bottom` | integer |  |
| `limit_enabled` | true or false |  |
| `limit_left` | integer |  |
| `limit_right` | integer |  |
| `limit_smoothed` | true or false |  |
| `limit_top` | integer |  |
| `offset` | Vector2(x, y), or the Vector2i spelling Godot converts |  |
| `position_smoothing_enabled` | true or false |  |
| `position_smoothing_speed` | float >= 0 | error below |
| `process_callback` | enum 0-1 (PHYSICS/IDLE) | warning |
| `rotation_smoothing_enabled` | true or false |  |
| `rotation_smoothing_speed` | float >= 0 | error below |
| `zoom` | Vector2(x, y), neither component (near-)zero |  |

| Rule | Reports | Severity |
| --- | --- | --- |
| `binary-resource-reference` (all nodes) | `binary-resource-reference` | info |
| `valid-canvasitem-clip-ancestry` (type-family match) | `canvasitem-ancestor-clips-children` | warning |
|  | `canvasitem-ancestor-is-canvasgroup` | warning |
| `valid-camera2d-properties` | `camera2d-multiple-enabled` | info |
|  | `camera2d-invalid-horizontal-limits` | info |
|  | `camera2d-invalid-vertical-limits` | info |
|  | `camera2d-smoothing-speed-zero` | info |
|  | `camera2d-rotation-smoothing-speed-zero` | info |
<!-- lint:end -->

`zoom` falls back to `(1, 1)` only when absent or ungrammatical, so a zero or negative
component that strict rejects renders as authored. `anchor_mode` falls back to
`DRAG_CENTER`, the four `limit_*` keys to plus or minus `10000000`, `limit_enabled` to
`true` and `offset` to `(0, 0)`. `enabled` is `true` unless the value reads as `false`.
The smoothing, drag and `editor_draw_*` keys are never read.

## Current camera

The In-game mode draws each viewport through its current Camera2D. The first enabled camera to enter claims a viewport with none (`camera_2d.cpp:353-355`).

- A host's `make_current` moves it. On a camera that is not enabled, it changes nothing and warns, as Godot's `ERR_FAIL_COND` does (`camera_2d.cpp:584-586`).
- `set('enabled', false)` on the current camera passes the viewport to the first enabled camera in tree order (`camera_2d.cpp:522-536`).
- `set('enabled', true)` claims a viewport with no camera, and leaves a viewport that has one.
- The 2D mode keeps the editor's view.
- With the project's `rendering/2d/snap/snap_2d_transforms_to_pixel`, the moved canvas rounds to a pixel of the window. The rounding depends on whether each side of the window is odd or even (`renderer_viewport.cpp:45-73`).
- With `ignore_rotation` off, the view turns with the camera's global rotation, and the limits clamp the turned corner (`camera_2d.cpp:212-259`).
- A top-left view clamps to the limits over no width, as Godot's corner test does.
- A camera under a CanvasLayer frames from its position in the layer's canvas (`canvas_item.cpp:176-185`).
- A camera whose parent is a Node3D frames the viewport's canvas, as any canvas item there draws on it (`canvas_item.cpp:246-267`).

## Known limitations

- **Approximated** The main 2D stage opens on the whole scene rather than the enabled
  camera's view, which a Cameras panel row shows on request.
