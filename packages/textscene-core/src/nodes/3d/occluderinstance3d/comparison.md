---
type: OccluderInstance3D
category: 3D
status: done
fixture: occlusion-culling/unit-occlusion-culling.tscn
image: unit-occlusion-culling
camera: Root/Camera3D
renders_as: nothing of its own, a culler of the meshes wholly behind its occluder
---

# OccluderInstance3D

Holds a baked occluder shape for Godot's occlusion culling. It draws nothing, and its children still show. When the project turns `rendering/occlusion_culling/use_occlusion_culling` on, a mesh wholly hidden behind the occluders, as seen from the camera, is not drawn. A SubViewport culls only with its own `use_occlusion_culling` on. A mesh with `ignore_occlusion_culling` always draws, and an occluded mesh still casts its shadows. The comparison shows the sphere behind the wall culled, and the sphere that ignores culling and the bar past the wall's edge drawn.

The selection box is the AABB of the occluder: the vertices its mesh builds, grown from the origin (`occluder_instance_3d.cpp:50-58`). A polygon that cannot triangulate has no box.

## Linting

<!-- lint:begin OccluderInstance3D -->
Strict parsing format-checks these `OccluderInstance3D` properties, plus 1 inherited from VisualInstance3D, 17 inherited from Node3D, 10 inherited from Node. A malformed value is always an **error**; a value that is merely outside a bound is an error only where Godot's setter refuses it, and a **warning** where only the property's inspector hint states the bound (ADR-0032).

| Property | Accepts | Out of range |
| --- | --- | --- |
| `bake_mask` | 32-bit layer mask (layers 1-32) |  |
| `bake_simplification_distance` | float 0-2 | error below, warning above |
| `occluder` | null, SubResource("id"), ExtResource("id") or Resource("path") |  |

| Rule | Reports | Severity |
| --- | --- | --- |
| `binary-resource-reference` (all nodes) | `binary-resource-reference` | info |
| `valid-node3d-visibility` (type-family match) | `valid-node3d-visibility` | error |
| `valid-occluderinstance3d-configuration` | `occluderinstance3d-empty-bake-mask` | warning |
|  | `occluderinstance3d-missing-occluder` | warning |
<!-- lint:end -->

The lenient parser reuses `parseNode3D`, which reads only `transform` and `visible`. A malformed `bake_mask = "off"` or a `bake_simplification_distance = -5` parses with no warning and reaches no in-memory state, while strict reports it.

An `occluder` reads the same from the scene, from a `.tres` and from a sub-resource of a `.tres`. A resource that is no Occluder3D gives an empty selection box.
