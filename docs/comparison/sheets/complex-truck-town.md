---
type: Truck Town
category: Complex Scenes
fixture: demos/3d/truck_town/town/town_scene.tscn
renders_as: Godot's Truck Town world through the scene's own camera
---

# Truck Town

Godot's Truck Town demo: the town, the largest scene in the corpus, and the two vehicles.
The vehicles use Godot 4.2+ compressed ArrayMesh attributes across a whole body.

## The town
<!-- compare: image=complex-truck-town status=limitation fixture=demos/3d/truck_town/town/town_scene.tscn -->

`town_scene.tscn`: a glTF town, ten instanced lamps, a CSG racetrack, a procedural sky
with fog and AgX tonemapping, a shadow-casting sun and a Control UI. Neither automatic
framing suits it, so both sides look through the scene's `PreviewCamera`.

It exercises:

- A glTF scene instanced as a PackedScene, with nested glTF tree instances
- The `.gltf.import` sidecar's `root_scale` (ADR-0028), which sizes the trees
- A CSGPolygon3D racetrack swept along a Path3D
- DirectionalLight3D shadows over open terrain
- An external `sky_material` and sky ambient light
- Material overrides on nodes inside the instanced glTF

Geometry, framing, tree scale, the sky, the fog, the ground and the override materials match.

- **Needs runtime** The town has no vehicles. The game spawns them at runtime.

## Trailer truck
<!-- compare: image=complex-truck-town-trailer status=done fixture=demos/3d/truck_town/vehicles/trailer_truck.tscn -->

A cab and a trailer built from external compressed ArrayMeshes, with a livery decal and
three blob-shadow decals. Every part sits where Godot puts it, and the shading matches. The
project's `texture_mipmap_bias` of -0.5 sharpens the livery lettering, on the decal as on a material.
Both sides draw the exhaust smoke after one `lifetime` (1.25 s). Each side picks its own
particle seed, so the individual puffs differ.

## Tow truck
<!-- compare: image=complex-truck-town-tow status=done fixture=demos/3d/truck_town/vehicles/tow_truck.tscn -->

A tow truck and the towed vehicle. One mesh mixes compressed and uncompressed surfaces.
Every part sits where Godot puts it, and each blob shadow reaches the ground and never the
bodywork (`Decal.cull_mask`). The shading and the grey metal chain links match.

## Instanced GLB blend shapes
<!-- compare: image=unit-glb-blend-shapes status=done fixture=unit-glb-blend-shapes.tscn -->

An imported GLB starts every blend shape at zero. The right instance applies its own
`blend_shapes/lift` weight of `0.5`. An empty or missing name uses `morph_<index>`.
