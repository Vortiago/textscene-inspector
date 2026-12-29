---
type: RayCast2D
category: 2D
status: limitation
fixture: unit-ray-cast-2d.tscn
# image: unit-ray-cast-2d
visual: false
renders_as: a toggle-gated arrow
---

# RayCast2D

Casts a ray each physics frame toward `target_position` and reports the first hit. Godot draws the ray in the editor and under "Visible Collision Shapes", and the previewer draws the same arrow as the node's own pixels.

## Linting

<!-- lint:begin RayCast2D -->
Strict parsing format-checks these `RayCast2D` properties, plus 12 inherited from Node2D, 16 inherited from CanvasItem, 10 inherited from Node. A malformed value is always an **error**; a value that is merely outside a bound is an error only where Godot's setter refuses it, and a **warning** where only the property's inspector hint states the bound (ADR-0032).

| Property | Accepts | Out of range |
| --- | --- | --- |
| `collide_with_areas` | true or false |  |
| `collide_with_bodies` | true or false |  |
| `collision_mask` | 32-bit layer mask (layers 1-32) |  |
| `enabled` | true or false |  |
| `exclude_parent` | true or false |  |
| `hit_from_inside` | true or false |  |
| `target_position` | Vector2(x, y), or the Vector2i spelling Godot converts |  |

| Rule | Reports | Severity |
| --- | --- | --- |
| `binary-resource-reference` (all nodes) | `binary-resource-reference` | info |
| `valid-canvasitem-clip-ancestry` (type-family match) | `canvasitem-ancestor-clips-children` | warning |
|  | `canvasitem-ancestor-is-canvasgroup` | warning |
| `valid-raycast2d` | `raycast2d-no-collide-target` | info |
|  | `raycast2d-zero-mask` | info |
<!-- lint:end -->

The lenient parser reads `target_position` and `enabled`, and a malformed value falls back to the default with a warning. The other properties steer only the physics query.

## Drawing

A line 1.4 px wide runs from the origin to an arrow head at `target_position`, in `Color(0, 0.6, 0.7, 0.42)`. The head is two thirds of the length, from 1.4 to 6 px. A target shorter than 1.4 px draws the head alone (`ray_cast_2d.cpp:236-259`). With `enabled` off, the colour is the grey of its value. The scene `unit-collision-casts-joints-2d.tscn` draws rays of several targets.

## Known limitations

- **Editor only** The ray draws only while the Gizmos or the collision-shape toggle is on.
- **Needs runtime** Only a running game finds a hit, which turns the ray red.
