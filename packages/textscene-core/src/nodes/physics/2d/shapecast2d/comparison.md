---
type: ShapeCast2D
category: 2D
status: limitation
fixture: unit-shape-cast-2d.tscn
# image: unit-shape-cast-2d
visual: false
renders_as: a toggle-gated chain of shapes with an arrow
---

# ShapeCast2D

Sweeps a `Shape2D` from its origin to `target_position` to detect collisions. Godot draws the swept shape in the editor and under "Visible Collision Shapes", and the previewer draws the same chain as the node's own pixels.

## Linting

<!-- lint:begin ShapeCast2D -->
Strict parsing format-checks these `ShapeCast2D` properties, plus 12 inherited from Node2D, 16 inherited from CanvasItem, 10 inherited from Node. A malformed value is always an **error**; a value that is merely outside a bound is an error only where Godot's setter refuses it, and a **warning** where only the property's inspector hint states the bound (ADR-0032).

| Property | Accepts | Out of range |
| --- | --- | --- |
| `collide_with_areas` | true or false |  |
| `collide_with_bodies` | true or false |  |
| `collision_mask` | 32-bit layer mask (layers 1-32) |  |
| `collision_result` | any value (no format constraint) |  |
| `enabled` | true or false |  |
| `exclude_parent` | true or false |  |
| `margin` | float 0-100 | warning |
| `max_results` | integer |  |
| `shape` | null, SubResource("id"), ExtResource("id") or Resource("path") |  |
| `target_position` | Vector2(x, y), or the Vector2i spelling Godot converts |  |

| Rule | Reports | Severity |
| --- | --- | --- |
| `binary-resource-reference` (all nodes) | `binary-resource-reference` | info |
| `valid-canvasitem-clip-ancestry` (type-family match) | `canvasitem-ancestor-clips-children` | warning |
|  | `canvasitem-ancestor-is-canvasgroup` | warning |
| `valid-shapecast2d` | `shapecast2d-no-collide-target` | info |
|  | `shapecast2d-zero-mask` | info |
|  | `shapecast2d-missing-shape` | warning |
<!-- lint:end -->

The lenient parser reads `shape`, `target_position` and `enabled`, and a malformed value falls back to the default with a warning. The other properties steer only the physics query.

## Drawing

The shape draws at each step from the origin to `target_position`, four steps for each diagonal of its `get_rect` and at least two. An arrow to the target follows, as RayCast2D draws it (`shape_cast_2d.cpp:237-271`). With `enabled` off, the colour is the grey of its value. A cast with no `shape` draws nothing. The scene `unit-collision-casts-joints-2d.tscn` draws casts of several shapes and targets.

## Known limitations

- **Editor only** The cast draws only while the Gizmos or the collision-shape toggle is on.
- **Needs runtime** Only a running game finds a hit, which turns the cast red.
- **Approximated** A cast of more than 16384 steps draws its arrow alone, with a warning.
