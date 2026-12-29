---
type: CollisionPolygon2D
category: 2D
status: done
fixture: unit-collision-polygon-2d.tscn
# image: unit-collision-polygon-2d
visual: false
renders_as: a toggle-gated collision polygon
---

# CollisionPolygon2D

Gives a polygon collision shape to a CollisionObject2D parent. It draws only under "Visible Collision Shapes" (ADR-0005, ADR-0006), so a plain capture draws nothing. It draws as the node's own pixels, so a CanvasModulate and the 2D lights reach it as in Godot.

## Linting

<!-- lint:begin CollisionPolygon2D -->
Strict parsing format-checks these `CollisionPolygon2D` properties, plus 12 inherited from Node2D, 16 inherited from CanvasItem, 10 inherited from Node. A malformed value is always an **error**; a value that is merely outside a bound is an error only where Godot's setter refuses it, and a **warning** where only the property's inspector hint states the bound (ADR-0032).

| Property | Accepts | Out of range |
| --- | --- | --- |
| `build_mode` | enum 0-1 (BUILD_SOLIDS/BUILD_SEGMENTS) | error |
| `disabled` | true or false |  |
| `one_way_collision` | true or false |  |
| `one_way_collision_margin` | float 0-128 | warning |
| `polygon` | PackedVector2Array(x, y, …) |  |

| Rule | Reports | Severity |
| --- | --- | --- |
| `binary-resource-reference` (all nodes) | `binary-resource-reference` | info |
| `valid-canvasitem-clip-ancestry` (type-family match) | `canvasitem-ancestor-clips-children` | warning |
|  | `canvasitem-ancestor-is-canvasgroup` | warning |
| `valid-collisionpolygon2d` | `collisionpolygon2d-no-parent` | warning |
|  | `collisionpolygon2d-invalid-parent` | warning |
|  | `collisionpolygon2d-empty-polygon` | warning |
|  | `collisionpolygon2d-insufficient-points` | warning |
|  | `collisionpolygon2d-one-way-ignored` | warning |
<!-- lint:end -->

The lenient parser reads `polygon`, `build_mode` and `one_way_collision`. A malformed value falls back to the default with a warning. `disabled` and `one_way_collision_margin` change nothing that Godot draws, so only the strict parser reads them.

## Drawing

A polygon of three points or more draws its closed outline as one pixel lines, in `Color(0, 0.6, 0.7, 0.42)`. In the solids mode, its convex pieces fill under the outline at half the alpha, each in the next hue (`collision_polygon_2d.cpp:132-149`). The segments mode draws the outline alone. `one_way_collision` adds an opaque arrow, also for a polygon of too few points (`collision_polygon_2d.cpp:152-171`). The scene `unit-collision-casts-joints-2d.tscn` draws each mode.

## Known limitations

- **Editor only** The polygon draws only while the collision-shape toggle is on.
- **Approximated** A polygon whose convex pieces take over about a second to find draws its outline alone, with a warning.
