---
type: CollisionShape3D
category: 3D
status: limitation
fixture: unit-rigidbody3d.tscn
image: unit-rigidbody3d
renders_as: a toggle-gated collision outline and fill
---

# CollisionShape3D

Attaches a collision shape to a physics body and has no visible form at runtime. Its outline and fill draw only when "Visible Collision Shapes" is on (ADR-0005, ADR-0006). The salmon cube on screen is the sibling mesh.

## Linting

<!-- lint:begin CollisionShape3D -->
Strict parsing format-checks these `CollisionShape3D` properties, plus 17 inherited from Node3D, 10 inherited from Node. A malformed value is always an **error**; a value that is merely outside a bound is an error only where Godot's setter refuses it, and a **warning** where only the property's inspector hint states the bound (ADR-0032).

| Property | Accepts | Out of range |
| --- | --- | --- |
| `debug_color` | Color(r, g, b, a), or the colour string or int it converts |  |
| `debug_fill` | true or false |  |
| `disabled` | true or false |  |
| `shape` | null, SubResource("id"), ExtResource("id") or Resource("path") |  |

| Rule | Reports | Severity |
| --- | --- | --- |
| `binary-resource-reference` (all nodes) | `binary-resource-reference` | info |
| `valid-node3d-visibility` (type-family match) | `valid-node3d-visibility` | error |
| `valid-collisionshape3d` | `collisionshape3d-requires-shape` | warning |
|  | `collisionshape3d-invalid-parent` | warning |
|  | `collisionshape3d-no-parent` | warning |
|  | `collisionshape3d-non-uniform-scale` | warning |
|  | `collisionshape3d-concave-under-rigidbody` | warning |
|  | `collisionshape3d-worldboundary-under-rigidbody` | warning |
|  | `collisionshape3d-concave-under-characterbody` | warning |
<!-- lint:end -->

`shape` is copied through verbatim with no format check. An absent or unparseable `disabled` is off. `debug_color` falls back to the project default `Color(0, 0.6, 0.7, 0.42)` and `debug_fill` to on, each for an absent or unparseable value, with no warning.

A `shape` reads the same from the scene, from a `.tres` and from a sub-resource of a `.tres`. A resource that is no Shape3D leaves the slot empty and draws nothing, as in Godot.

The outline draws in `debug_color` at its alpha. The fill draws at a sixteenth of that alpha (`shape_3d.cpp:100-141`). An alpha above 1 gives a stronger fill, and the outline of an alpha of 1 (`rendering_server.cpp:703-718`). A face shows from its front only, so a shape with the camera inside it and a WorldBoundaryShape3D from below show no fill. A SeparationRayShape3D has no face, and `debug_fill = false` draws the outline alone.

Both draw in the scene, as Godot's collision material does (`scene_tree.cpp:1019-1038`). A nearer surface hides them, and no light and no fog reaches them. A transparent surface with a render priority above -127 draws over them.

A shape draws only below a direct parent that is a CollisionObject3D (`collision_shape_3d.cpp:83`). A `disabled` shape draws nothing, and an animation of `disabled` hides or shows it (`collision_object_3d.cpp:388`). `visible` does not matter: a hidden shape, or one below a hidden node, draws as in a game (`unit-collision-visibility.tscn`). The Godot editor hides that one.

`debug_color` and `debug_fill` belong to the shape resource. Where several CollisionShape3D nodes use one shape, the last value that loads sets it for all of them (`collision_shape_3d.cpp:200-209`, `:252-279`). In one scene that is the last heading in the file that stores a value. A value that an outer scene sets on a node of an instance loads after each value inside the instance. The instances of a scene share its shapes too, unless the shape sets `resource_local_to_scene` (`packed_scene.cpp:701-729`).

## Known limitations

- **Editor only** The outline and the fill draw only while the collision-shape toggle is on.
