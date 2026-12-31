---
type: CollisionPolygon3D
category: 3D
status: done
fixture: unit-collision-polygon-3d.tscn
# image: unit-collision-polygon-3d
visual: false
renders_as: a toggle-gated collision outline and fill
---

# CollisionPolygon3D

Gives a CollisionObject3D parent a collision shape extruded from a 2D polygon. It has no visible form at runtime. Its outline and fill draw only under "Visible Collision Shapes" (ADR-0005, ADR-0006), so a plain capture draws nothing.

The polygon is cut into convex pieces, and each piece is a prism that reaches half of `depth` to each side of the polygon (`collision_polygon_3d.cpp:40-77`). Each prism draws its own outline and fill, so the cuts between the pieces show. A polygon of fewer than three points draws nothing. The scene `unit-collision-visibility.tscn` draws an L of two prisms and an unfilled star of three.

`debug_color` and `debug_fill` work as on a CollisionShape3D, but each CollisionPolygon3D keeps its own. `margin` changes no line. The nodes that draw are those that draw for a CollisionShape3D.

## Linting

<!-- lint:begin CollisionPolygon3D -->
Strict parsing format-checks these `CollisionPolygon3D` properties, plus 17 inherited from Node3D, 10 inherited from Node. A malformed value is always an **error**; a value that is merely outside a bound is an error only where Godot's setter refuses it, and a **warning** where only the property's inspector hint states the bound (ADR-0032).

| Property | Accepts | Out of range |
| --- | --- | --- |
| `debug_color` | Color(r, g, b, a), or the colour string or int it converts |  |
| `debug_fill` | true or false |  |
| `depth` | float |  |
| `disabled` | true or false |  |
| `margin` | float 0.001-10 | warning |
| `polygon` | PackedVector2Array(x, y, …) |  |

| Rule | Reports | Severity |
| --- | --- | --- |
| `binary-resource-reference` (all nodes) | `binary-resource-reference` | info |
| `valid-node3d-visibility` (type-family match) | `valid-node3d-visibility` | error |
| `valid-collisionpolygon3d` | `collisionpolygon3d-no-parent` | warning |
|  | `collisionpolygon3d-invalid-parent` | warning |
|  | `collisionpolygon3d-empty-polygon` | warning |
|  | `collisionpolygon3d-non-uniform-scale` | warning |
<!-- lint:end -->

The lenient parser never reads `margin`. A malformed `polygon` draws nothing, with a warning. The other properties fall back to their defaults.
