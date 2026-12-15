---
type: LookAtModifier3D
category: 3D
status: limitation
fixture: unit-look-at-modifier-3d-ribbon.tscn
image: unit-look-at-modifier-3d-ribbon
renders_as: nothing (a transform-only modifier that edits the Skeleton3D pose)
---

# LookAtModifier3D

LookAtModifier3D turns a bone toward a target, as the ribbon points the negative Y axis of b2 at Target. The preview applies the local offset from the bone, another bone or an external node, both rotation axes, symmetric or signed limits, damping and influence.

A zero `duration` turns the bone immediately. A timed turn follows `transition_type` and `ease_type` over `duration` seconds of playback. The first turn starts at the identity rotation. A flip starts a new turn from the preceding frame's rotation.

With angle limits or partial influence, the turn passes through the bone's rest rotation by default. With `relative` on, it passes through the current pose rotation.

## Linting

<!-- lint:begin LookAtModifier3D -->
Strict parsing format-checks these `LookAtModifier3D` properties, plus 2 inherited from SkeletonModifier3D, 17 inherited from Node3D, 10 inherited from Node. A malformed value is always an **error**; a value that is merely outside a bound is an error only where Godot's setter refuses it, and a **warning** where only the property's inspector hint states the bound (ADR-0032).

| Property | Accepts | Out of range |
| --- | --- | --- |
| `bone` | integer >= -1 | error below |
| `bone_name` | quoted string, or the &"…" StringName or NodePath("…") it converts |  |
| `duration` | float >= 0 | warning below |
| `ease_type` | enum 0-3 (In/Out/InOut/OutIn) | warning |
| `forward_axis` | enum 0-5 (+X/-X/+Y/-Y/+Z/-Z) | warning |
| `origin_bone` | integer >= -1 | error below |
| `origin_bone_name` | quoted string, or the &"…" StringName or NodePath("…") it converts |  |
| `origin_external_node` | NodePath("path/to/node") |  |
| `origin_from` | enum 0-2 (Self/SpecificBone/ExternalNode) | warning |
| `origin_offset` | Vector3(x, y, z), or the Vector3i spelling Godot converts |  |
| `origin_safe_margin` | float >= 0 | warning below |
| `primary_damp_threshold` | float 0-1 | warning |
| `primary_limit_angle` | radians, 0° to 360° | warning |
| `primary_negative_damp_threshold` | float 0-1 | warning |
| `primary_negative_limit_angle` | radians, 0° to 180° | warning |
| `primary_positive_damp_threshold` | float 0-1 | warning |
| `primary_positive_limit_angle` | radians, 0° to 180° | warning |
| `primary_rotation_axis` | enum 0-2 (X/Y/Z) | warning |
| `relative` | true or false |  |
| `secondary_damp_threshold` | float 0-1 | warning |
| `secondary_limit_angle` | radians, 0° to 360° | warning |
| `secondary_negative_damp_threshold` | float 0-1 | warning |
| `secondary_negative_limit_angle` | radians, 0° to 180° | warning |
| `secondary_positive_damp_threshold` | float 0-1 | warning |
| `secondary_positive_limit_angle` | radians, 0° to 180° | warning |
| `symmetry_limitation` | true or false |  |
| `target_node` | NodePath("path/to/node") |  |
| `transition_type` | enum 0-11 (Linear/Sine/Quint/Quart/Quad/Expo/Elastic/Cubic/Circ/Bounce/Back/Spring) | warning |
| `use_angle_limitation` | true or false |  |
| `use_secondary_rotation` | true or false |  |

| Rule | Reports | Severity |
| --- | --- | --- |
| `binary-resource-reference` (all nodes) | `binary-resource-reference` | info |
| `valid-node3d-visibility` (type-family match) | `valid-node3d-visibility` | error |
| `valid-skeletonmodifier3d-parent` (type-family match) | `skeletonmodifier3d-parent-not-skeleton3d` | warning |
| `valid-lookatmodifier3d-rotation-axes` | `lookatmodifier3d-parallel-rotation-axes` | warning |
<!-- lint:end -->

A nonempty `bone_name` takes precedence over the `bone` index. If the selected name or index does not resolve, the modifier makes no edit. An unresolved origin falls back to the bone's own space. The parser preserves angles outside the inspector hints.

## Known limitations

- **Approximated** Godot starts the transition on the scene's first process frame and the preview starts it on the first frame of playback.
- **Approximated** A skeleton with no bone track in the playing clip keeps its still pose.
- **Approximated** The modifier uses the target's saved position, so only bone tracks can trigger flips during playback.
- **Not drawn** A modifier under a Skeleton3D inside an instanced GLB leaves the pose unchanged.
- **Approximated** A target or origin on or below a BoneAttachment3D can use its initial placement instead of its last update.
