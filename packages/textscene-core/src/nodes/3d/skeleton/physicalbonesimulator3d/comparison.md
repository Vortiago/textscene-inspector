---
type: PhysicalBoneSimulator3D
category: 3D
status: unimplemented
fixture: unit-physical-bone-simulator-3d.tscn
# image: unit-physical-bone-simulator-3d
visual: false
renders_as: nothing yet, Godot drives its ragdoll through the physics server, the previewer does not
---

# PhysicalBoneSimulator3D

The simulator drives a ragdoll. It hands the `PhysicalBone3D` nodes beneath it to the physics server, and each frame it writes their poses back onto its parent Skeleton3D. Godot runs that loop, and the previewer does not simulate it (ADR-0045). The simulator still takes its place among the skeleton's modifiers. While it is `active`, each pass puts the first body on each bone back on its seat, on the pose at that place.

## Linting

<!-- lint:begin PhysicalBoneSimulator3D -->
Strict parsing format-checks the inherited set (2 inherited from SkeletonModifier3D, 17 inherited from Node3D, 10 inherited from Node); `PhysicalBoneSimulator3D` declares none of its own. A malformed value is always an **error**; a value that is merely outside a bound is an error only where Godot's setter refuses it, and a **warning** where only the property's inspector hint states the bound (ADR-0032).

| Rule | Reports | Severity |
| --- | --- | --- |
| `binary-resource-reference` (all nodes) | `binary-resource-reference` | info |
| `valid-node3d-visibility` (type-family match) | `valid-node3d-visibility` | error |
| `valid-skeletonmodifier3d-parent` (type-family match) | `skeletonmodifier3d-parent-not-skeleton3d` | warning |
<!-- lint:end -->

PhysicalBoneSimulator3D declares no validator of its own, and `index.ts` registers the SkeletonModifier3D parse, which reads `active` and `influence`. The simulator writes no pose, so `influence` changes nothing.
