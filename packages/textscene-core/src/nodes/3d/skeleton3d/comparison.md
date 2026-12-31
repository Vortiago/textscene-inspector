---
type: Skeleton3D
category: 3D
status: limitation
fixture: unit-mesh-instance-3d-skinned-ribbon.tscn
image: unit-mesh-instance-3d-skinned-ribbon
renders_as: its bone gizmo, over a group that poses the meshes bound to it
---

# Skeleton3D

Holds the bone hierarchy that deforms attached meshes. It draws only its editor gizmo. The previewer poses the bones at load. A bone track can target a Skeleton3D in the scene or in an instanced GLB. The skinned mesh and BoneAttachment3D children follow the bone. Stopping restores the imported pose with the scene’s overrides. An AnimationPlayer that plays a clip writes the pose of each bone the clip keys, with the position scaled by `motion_scale`. It runs the CopyTransformModifier3D children of the skeleton on that pose, in child order. It binds each MeshInstance3D that names the skeleton through `skeleton`. The mesh takes the Skin it sets, by bind name or bone index, or Godot's automatic skin where `skin` is unset. A binding reaches into and out of an instanced scene. The fixture's ribbon bends where its third bone turns.

In an instanced GLB, the scene can pose a bone by its index in the imported Skeleton3D.
Each skinned mesh and BoneAttachment3D follows the pose. A disabled bone uses its rest transform.
With `show_rest_only`, every bone uses its rest transform (`skeleton_3d.cpp:551`).

## The bone gizmo

The **Gizmos** toggle shows the bones as Godot's editor draws them (`skeleton_3d_editor_plugin.cpp:1784`). An octahedron runs from each bone to each of its children. Three short axes draw at each bone that has a child, and at the last child of each bone. The skin of the skeleton moves the lines to the pose. They follow a clip, a pose in the scene file and the skeleton modifiers. A skeleton in an instanced GLB draws its bones too. The previewer draws no edit handles and highlights no picked bone.

An unselected skeleton draws in `skeleton` orange behind the meshes in front of it. A selected one draws in the lighter vertex colours, over the scene. Neither takes the grey of an instanced scene, because the plugin makes both materials itself.

## Linting

<!-- lint:begin Skeleton3D -->
Strict parsing format-checks these `Skeleton3D` properties, plus 17 inherited from Node3D, 10 inherited from Node. A malformed value is always an **error**; a value that is merely outside a bound is an error only where Godot's setter refuses it, and a **warning** where only the property's inspector hint states the bound (ADR-0032).

| Property | Accepts | Out of range |
| --- | --- | --- |
| `animate_physical_bones` | true or false |  |
| `bones/*` | leaf `name` (non-empty, no colon or slash), `parent` (int from -1, never the bone itself), `rest` (Transform3D), `enabled` (bool), `position` and `scale` (Vector3), `rotation` (Quaternion), `bone_meta`, or the 3.x `pose` and `bound_children` |  |
| `modifier_callback_mode_process` | enum 0-2 (PHYSICS/IDLE/MANUAL) | warning |
| `motion_scale` | float >= 0.001 | error at or below 0, warning below 0.001 |
| `show_rest_only` | true or false |  |

| Rule | Reports | Severity |
| --- | --- | --- |
| `binary-resource-reference` (all nodes) | `binary-resource-reference` | info |
| `valid-node3d-visibility` (type-family match) | `valid-node3d-visibility` | error |
| `valid-skeleton3d-usage` | `skeleton3d-debug-mode` | info |
|  | `skeleton3d-deprecated-feature` | warning |
|  | `skeleton3d-deprecated-bone-pose` | warning |
|  | `skeleton3d-bone-name-order` | error |
|  | `skeleton3d-duplicate-bone-name` | error |
<!-- lint:end -->

The parser reads `show_rest_only` and the bone table: `name`, `parent`, `rest`, `enabled`, `position`, `rotation` and `scale`. It reads `motion_scale`, and `animate_physical_bones`, which decides whether a PhysicalBone3D child follows the pose. It does not read `modifier_callback_mode_process`, which never moves a frozen frame.

## Known limitations

- **Needs runtime** Godot runs every SkeletonModifier3D type, but here only the bone pose and a CopyTransformModifier3D act.
- **Editor only** The bones draw for every skeleton when the Gizmos toggle is on, which a capture keeps off.
