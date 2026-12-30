---
type: RootMotionView
category: 3D
status: limitation
fixture: unit-root-motion-view.tscn
# image: unit-root-motion-view
visual: false
renders_as: a toggle-gated grid of fading lines
---

# RootMotionView

An editor helper that draws a fading grid under an AnimationMixer to show its root motion. A running game draws nothing. The previewer draws the grid at rest, as Godot's editor draws it before an animation plays.

## Editor grid

The grid is a square of cells of `cell_size` in the node's XZ plane, one cell past `radius` (`root_motion_view.cpp:132-164`). Its lines have the colour `color`, and their alpha falls from that of `color` at the origin to zero at `radius`. The material is unshaded and alpha blended. It tests the depth and writes none, so a nearer surface hides the grid, and it takes the fog and the tonemapper of the scene.

A node with no `animation_path` draws the grid too. `zero_y` and `animation_path` change nothing at rest. A `radius` or a `cell_size` that is not positive draws nothing, unless both are negative. A grid of over 512 cells to each side draws nothing here, and the console warns. The selection does not change the grid, and the selection box is the `get_aabb` of the node (`root_motion_view.cpp:169-171`). The scene `unit-root-motion-view-grid.tscn` draws two grids.

## Linting

<!-- lint:begin RootMotionView -->
Strict parsing format-checks these `RootMotionView` properties, plus 1 inherited from VisualInstance3D, 17 inherited from Node3D, 10 inherited from Node. A malformed value is always an **error**; a value that is merely outside a bound is an error only where Godot's setter refuses it, and a **warning** where only the property's inspector hint states the bound (ADR-0032).

| Property | Accepts | Out of range |
| --- | --- | --- |
| `animation_path` | NodePath("path/to/node") |  |
| `cell_size` | float >= 0.1 | warning below |
| `color` | Color(r, g, b, a), or the colour string or int it converts |  |
| `radius` | float >= 0.1 | warning below |
| `zero_y` | true or false |  |

| Rule | Reports | Severity |
| --- | --- | --- |
| `binary-resource-reference` (all nodes) | `binary-resource-reference` | info |
| `valid-node3d-visibility` (type-family match) | `valid-node3d-visibility` | error |
<!-- lint:end -->

The lenient parser reads `cell_size`, `radius` and `color`, and a malformed value falls back to the default. It does not read `zero_y` or `animation_path`, so only strict reports a malformed one.

## Known limitations

- **Editor only** The grid draws only while the Gizmos toggle is on, which a capture keeps off.
- **Needs runtime** The grid stays at rest while an AnimationPlayer or an AnimationTree plays root motion.
