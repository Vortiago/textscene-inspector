---
type: GPUParticlesAttractorBox3D
category: 3D
status: done
fixture: unit-gpuparticles3d-attractors.tscn
image: unit-gpuparticles3d-attractors
renders_as: a force on the particles inside its box
---

# GPUParticlesAttractorBox3D

A box-shaped attractor that pulls or pushes particles from nearby `GPUParticles3D` nodes toward or away from its origin. The previewer draws its editor gizmo. It acts on each GPUParticles3D whose `visibility_aabb` it overlaps, when their cull masks share a layer (`renderer_scene_cull.cpp:283-288`). It pulls or pushes each particle inside its box, by `strength`, `attenuation` and `directionality`. The node draws no volume of its own.

## Gizmo

The previewer draws the gizmo of Godot's editor in the attractor colour. It draws the 12 edges of the box of `size`, centred on the node. Godot draws it for every node, faint while the node is not selected (ADR-0056). The previewer draws no edit handles.

## Linting

<!-- lint:begin GPUParticlesAttractorBox3D -->

Strict parsing format-checks these `GPUParticlesAttractorBox3D` properties, plus 4 inherited from GPUParticlesAttractor3D, 1 inherited from VisualInstance3D, 17 inherited from Node3D, 10 inherited from Node. A malformed value is always an **error**; a value that is merely outside a bound is an error only where Godot's setter refuses it, and a **warning** where only the property's inspector hint states the bound (ADR-0032).

| Property | Accepts                              | Out of range  |
| -------- | ------------------------------------ | ------------- |
| `size`   | Vector3(x, y, z), each float >= 0.01 | warning below |

| Rule                                          | Reports                     | Severity |
| --------------------------------------------- | --------------------------- | -------- |
| `binary-resource-reference` (all nodes)       | `binary-resource-reference` | info     |
| `valid-node3d-visibility` (type-family match) | `valid-node3d-visibility`   | error    |

<!-- lint:end -->

The lenient parser reads `size` for the gizmo. A malformed `Vector3` keeps Godot's default. A `size` below `0.01` stays as Godot's setter keeps it, and only strict reports it.
