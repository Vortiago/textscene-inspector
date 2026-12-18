---
type: GridMap
category: 3D
status: limitation
fixture: unit-grid-map.tscn
image: unit-grid-map
renders_as: a THREE.InstancedMesh per MeshLibrary item surface in each octant, one THREE.Points per points surface, one THREE.LineSegments per lines surface
---

# GridMap

Instances each populated cell's `MeshLibrary` item mesh, batching the cells of each item in one octant of `cell_octant_size` cells a side into one `THREE.InstancedMesh`, as Godot gives each its own MultiMesh instance (`grid_map.cpp:771-792`). Each octant picks its mesh LODs from its own box, at a `lod_bias` of 1. Each surface of the item draws with its own material. The item mesh is an ArrayMesh or a PrimitiveMesh, embedded in the library or in its own `.tres`. A surface whose material billboards draws in that same draw, and its program turns each cell about its own origin as Godot's does. The fixture's nine flat tiles read as one grey surface receding to the upper right in both images.

Each mesh scales by `cell_scale` round its cell's place. A cell whose item has no mesh draws nothing.

A PointMesh item draws every cell's points as one `THREE.Points`, since three has no instanced form of it. A lines surface of an ArrayMesh item draws every cell's segments as one `THREE.LineSegments` the same way. Each cell's matrix moves its points and turns their +Z normal, as Godot lights a point that has no normal array. Both engines light an upright point and leave a point turned a half turn about Y in the dark.

A GridMap that holds `baked_meshes` draws them in place of its cells, as Godot does once a LightmapGI bakes it. Each baked mesh reads the lightmap the bake gives its index.

## Linting

<!-- lint:begin GridMap -->
Strict parsing format-checks these `GridMap` properties, plus 17 inherited from Node3D, 10 inherited from Node. A malformed value is always an **error**; a value that is merely outside a bound is an error only where Godot's setter refuses it, and a **warning** where only the property's inspector hint states the bound (ADR-0032).

| Property | Accepts | Out of range |
| --- | --- | --- |
| `bake_navigation` | true or false |  |
| `baked_meshes` | Array of resource references ([SubResource("id"), …]) |  |
| `cell_center_x` | true or false |  |
| `cell_center_y` | true or false |  |
| `cell_center_z` | true or false |  |
| `cell_octant_size` | integer, nonzero, 1-1024 hinted | warning |
| `cell_scale` | float |  |
| `cell_size` | Vector3(x, y, z), or the Vector3i spelling Godot converts |  |
| `collision_layer` | 32-bit layer mask (layers 1-32) |  |
| `collision_mask` | 32-bit layer mask (layers 1-32) |  |
| `collision_priority` | float |  |
| `data` | Dictionary literal { "cells": PackedInt32Array(...) } |  |
| `mesh_library` | null, SubResource("id"), ExtResource("id") or Resource("path") |  |
| `physics_material` | null, SubResource("id"), ExtResource("id") or Resource("path") |  |

| Rule | Reports | Severity |
| --- | --- | --- |
| `binary-resource-reference` (all nodes) | `binary-resource-reference` | info |
| `valid-node3d-visibility` (type-family match) | `valid-node3d-visibility` | error |
| `valid-gridmap-resources` | `gridmap-requires-mesh-library` | info |
<!-- lint:end -->

`cell_size` warns and falls back to Godot's default `Vector3(2, 2, 2)` on a malformed value. `cell_scale` warns and falls back to `1` on a malformed or non-finite value. `mesh_library` is copied straight through when present, with no check that it resolves. `cell_center_x`, `_y` and `_z` default to `true` when all three are absent. Otherwise each warns and falls back to `true` on its own through `boolOr`.

## Known limitations

- **Resource gap** A SystemFont always draws the default font, as Godot does when no OS font matches its names, where Godot draws a matching OS font.
