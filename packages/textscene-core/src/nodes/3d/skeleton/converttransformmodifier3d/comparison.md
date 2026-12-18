---
type: ConvertTransformModifier3D
category: 3D
status: limitation
fixture: unit-convert-transform-modifier-3d-ribbon.tscn
image: unit-convert-transform-modifier-3d-ribbon
renders_as: nothing (a transform-only modifier that edits the Skeleton3D pose)
---

# ConvertTransformModifier3D

Maps one component of a reference bone or node to a position, rotation or scale on another bone. The reference range clamps the input and the apply range sets the output. Equal reference bounds give a step. Additive settings use the pose as their base. Relative bone settings use the rest. The ribbon reverses the Z rotation of b2 on b4. The Skeleton3D pass runs active settings in index order, blends each by `amount` and blends the modifier by `influence`.

## Linting

<!-- lint:begin ConvertTransformModifier3D -->
Strict parsing format-checks these `ConvertTransformModifier3D` properties, plus 1 inherited from BoneConstraint3D, 2 inherited from SkeletonModifier3D, 17 inherited from Node3D, 10 inherited from Node. A malformed value is always an **error**; a value that is merely outside a bound is an error only where Godot's setter refuses it, and a **warning** where only the property's inspector hint states the bound (ADR-0032).

| Property | Accepts | Out of range |
| --- | --- | --- |
| `setting_count` | integer >= 0 | error below |
| `settings/*` | per-setting apply/ and reference/ transform_mode, axis, range_min, range_max, plus relative, additive and the BoneConstraint3D leaves |  |

| Rule | Reports | Severity |
| --- | --- | --- |
| `binary-resource-reference` (all nodes) | `binary-resource-reference` | info |
| `valid-node3d-visibility` (type-family match) | `valid-node3d-visibility` | error |
| `valid-skeletonmodifier3d-parent` (type-family match) | `skeletonmodifier3d-parent-not-skeleton3d` | warning |
| `valid-boneconstraint3d-setting-indices` (type-family match) | `boneconstraint3d-setting-index-out-of-range` | error |
| `valid-converttransformmodifier3d-ranges` (type-family match) | `converttransformmodifier3d-range-outside-mode-hint` | warning |
<!-- lint:end -->

The parser reads every setting and preserves values outside the inspector hints.

## Known limitations

- **Not drawn** A ConvertTransformModifier3D under a Skeleton3D inside an instanced GLB changes nothing, where Godot runs it.
- **Approximated** A reference below an attachment can read its initial seat or authored transform, where Godot reads the seat from the previous update.
