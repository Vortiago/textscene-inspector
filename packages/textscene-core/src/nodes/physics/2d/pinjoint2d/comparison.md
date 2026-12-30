---
type: PinJoint2D
category: 2D
status: limitation
fixture: unit-pin-joint-2d.tscn
# image: unit-pin-joint-2d
visual: false
renders_as: a toggle-gated marker
---

# PinJoint2D

Attaches two 2D physics bodies at a single point and lets them rotate freely. Godot draws a marker for it in the editor and under "Visible Collision Shapes", and the previewer draws the same marker as the node's own pixels.

## Linting

<!-- lint:begin PinJoint2D -->
Strict parsing format-checks these `PinJoint2D` properties, plus 4 inherited from Joint2D, 12 inherited from Node2D, 16 inherited from CanvasItem, 10 inherited from Node. A malformed value is always an **error**; a value that is merely outside a bound is an error only where Godot's setter refuses it, and a **warning** where only the property's inspector hint states the bound (ADR-0032).

| Property | Accepts | Out of range |
| --- | --- | --- |
| `angular_limit_enabled` | true or false |  |
| `angular_limit_lower` | radians, -180° to 180° | warning |
| `angular_limit_upper` | radians, -180° to 180° | warning |
| `motor_enabled` | true or false |  |
| `motor_target_velocity` | float |  |
| `softness` | float 0-16 | warning |

| Rule | Reports | Severity |
| --- | --- | --- |
| `binary-resource-reference` (all nodes) | `binary-resource-reference` | info |
| `valid-canvasitem-clip-ancestry` (type-family match) | `canvasitem-ancestor-clips-children` | warning |
|  | `canvasitem-ancestor-is-canvasgroup` | warning |
| `valid-joint` (type-family match) | `joint-not-connected` | warning |
|  | `joint-same-body` | warning |
<!-- lint:end -->

PinJoint2D reuses `parseNode2D` directly, so its own properties never reach the lenient parser. A bad `softness` is neither substituted nor defaulted, and only the strict parser reports it.

## Marker

Every node draws two 20 px bars crossing at its origin, in `Color(0.7, 0.6, 0, 0.5)` and 3 px wide (`pin_joint_2d.cpp:46-47`). The scene `unit-joint-2d-markers.tscn` holds the three joints' markers at several values, and `unit-collision-casts-joints-2d.tscn` draws them beside the casts.

## Known limitations

- **Editor only** The marker draws only while the Gizmos or the collision-shape toggle is on.
- **Needs runtime** Only a running game pins the two bodies at the origin, with `softness` and the angular limits and motor.
