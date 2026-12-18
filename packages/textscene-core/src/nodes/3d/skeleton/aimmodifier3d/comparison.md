---
type: AimModifier3D
category: 3D
status: limitation
fixture: unit-aim-modifier-3d-ribbon.tscn
image: unit-aim-modifier-3d-ribbon
renders_as: nothing (a transform-only modifier that edits the Skeleton3D pose)
---

# AimModifier3D

Aims the selected axis of a bone toward a reference bone or node. The shortest arc turns the axis directly. With `use_euler`, the bone turns about the primary axis and optionally a second axis. The starting transform comes from the pose when `relative` is on and from the rest otherwise. The ribbon aims the negative Y axis of b3 at a Node3D. The Skeleton3D pass runs active settings in index order, blends each by `amount` and blends the modifier by `influence`.

## Linting

<!-- lint:begin AimModifier3D -->
Strict parsing format-checks these `AimModifier3D` properties, plus 2 inherited from SkeletonModifier3D, 17 inherited from Node3D, 10 inherited from Node. A malformed value is always an **error**; a value that is merely outside a bound is an error only where Godot's setter refuses it, and a **warning** where only the property's inspector hint states the bound (ADR-0032).

| Property | Accepts | Out of range |
| --- | --- | --- |
| `setting_count` | integer >= 0 | error below |
| `settings/#/*` | setting |  |

| Rule | Reports | Severity |
| --- | --- | --- |
| `binary-resource-reference` (all nodes) | `binary-resource-reference` | info |
| `valid-node3d-visibility` (type-family match) | `valid-node3d-visibility` | error |
| `valid-skeletonmodifier3d-parent` (type-family match) | `skeletonmodifier3d-parent-not-skeleton3d` | warning |
| `valid-aimmodifier3d-rotation-axes` | `aimmodifier3d-parallel-rotation-axes` | warning |
| `valid-boneconstraint3d-setting-indices` (type-family match) | `boneconstraint3d-setting-index-out-of-range` | error |
<!-- lint:end -->

The parser reads every setting and preserves values outside the inspector hints.

## Known limitations

- **Not drawn** An AimModifier3D under a Skeleton3D inside an instanced GLB changes nothing, where Godot runs it.
- **Approximated** A reference below an attachment can read its initial seat or authored transform, where Godot reads the seat from the previous update.
