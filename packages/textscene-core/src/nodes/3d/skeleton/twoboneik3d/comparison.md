---
type: TwoBoneIK3D
category: 3D
status: limitation
fixture: unit-two-bone-ik-3d-ribbon.tscn
image: unit-two-bone-ik-3d-ribbon
renders_as: nothing (a transform-only modifier that edits the Skeleton3D pose)
---

# TwoBoneIK3D

The Skeleton3D pass aims two bones at a target and bends the chain toward a pole. The ribbon turns b1 and b3 to move b5, with optional roll to align the pole direction.

## Linting

<!-- lint:begin TwoBoneIK3D -->
Strict parsing format-checks these `TwoBoneIK3D` properties, plus 1 inherited from IKModifier3D, 2 inherited from SkeletonModifier3D, 17 inherited from Node3D, 10 inherited from Node. A malformed value is always an **error**; a value that is merely outside a bound is an error only where Godot's setter refuses it, and a **warning** where only the property's inspector hint states the bound (ADR-0032).

| Property | Accepts | Out of range |
| --- | --- | --- |
| `setting_count` | integer >= 0 | error below |
| `settings/*` | per-setting bone chain, pole direction and virtual end-bone setup |  |

| Rule | Reports | Severity |
| --- | --- | --- |
| `binary-resource-reference` (all nodes) | `binary-resource-reference` | info |
| `valid-node3d-visibility` (type-family match) | `valid-node3d-visibility` | error |
| `valid-skeletonmodifier3d-parent` (type-family match) | `skeletonmodifier3d-parent-not-skeleton3d` | warning |
| `valid-twoboneik3d-settings` (type-family match) | `twoboneik3d-pole-direction-vector-ignored` | error |
|  | `twoboneik3d-setting-missing-target-node` | warning |
| `valid-twoboneik3d-setting-indices` (type-family match) | `twoboneik3d-setting-index-out-of-range` | error |
<!-- lint:end -->

The parser ignores writes outside `setting_count` and preserves values beyond the inspector hints. A `pole_direction_vector` written before the custom direction is selected leaves the default zero vector. A bone name takes precedence over an index. A missing target, pole or joint leaves the pose unchanged.

## Known limitations

- **Not drawn** A TwoBoneIK3D under a Skeleton3D inside an instanced GLB leaves the pose unchanged.
- **Approximated** A target or pole on or below a BoneAttachment3D can use its initial transform instead of the previous seat.
