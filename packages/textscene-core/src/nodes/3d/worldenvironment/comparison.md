---
type: WorldEnvironment
category: 3D
status: done
fixture: unit-world-environment-basic.tscn
image: unit-world-environment-basic
renders_as: the scene's background and environment lighting
---

# WorldEnvironment

Applies the scene's Environment resource to the whole view and draws no geometry of its own. Here the Environment sets a flat dark-navy background and bluish volumetric fog, which hazes the background and washes out the boxes with distance. The previewer draws both and renders the node's children. The first WorldEnvironment with a valid Environment applies. One that names none, or a `.tres` that fails to load, leaves the view with no Environment: the project's clear colour under the LINEAR curve. That clear colour is then the ambient light, at energy 1 (`render_scene_data_rd.cpp:225-235`). A transparent viewport, or one that never clears, has a black clear colour, so it gets no ambient light.

## Linting

<!-- lint:begin WorldEnvironment -->
Strict parsing format-checks these `WorldEnvironment` properties, plus 10 inherited from Node. A malformed value is always an **error**; a value that is merely outside a bound is an error only where Godot's setter refuses it, and a **warning** where only the property's inspector hint states the bound (ADR-0032).

| Property | Accepts | Out of range |
| --- | --- | --- |
| `camera_attributes` | null, SubResource("id"), ExtResource("id") or Resource("path") |  |
| `compositor` | null, SubResource("id"), ExtResource("id") or Resource("path") |  |
| `environment` | null, SubResource("id"), ExtResource("id") or Resource("path") |  |

| Rule | Reports | Severity |
| --- | --- | --- |
| `binary-resource-reference` (all nodes) | `binary-resource-reference` | info |
| `valid-worldenvironment` | `worldenvironment-requires-environment` | warning |
|  | `single-worldenvironment` | warning |
<!-- lint:end -->

`environment` is assigned straight from the raw string with no format or resource-existence check. An absent `environment` falls back to `''` rather than raising strict's missing-environment warning, and an absent `camera_attributes` stays `undefined`.

## Exposure

The `camera_attributes` of the first WorldEnvironment that holds a valid one set the exposure of the world, apart from the Environment. The `attributes` of the Camera3D that a viewport renders through replace them for that viewport (`renderer_scene_cull.cpp`). A light holds its energy, and each render scales it by its own exposure, so a pass at 2 lights a world at 0 (`light_storage.cpp:656-658`). The exposure scales:

- the energy of each light, including the lights of a GLB file, and each emission.
- a colour background and a sky background, a colour before the linear conversion.
- the ambient light and the reflection of a sky, by the square.
- a baked lightmap, over the exposure of the bake.

A flat ambient light and the clear colour of a world with no Environment do not scale. A ReflectionProbe captures at the exposure of the world. Each render shows it at its own exposure over that one. The goldens in `scripts/visual/scenes/lighting.mjs` pin these.

With `auto_exposure_enabled`, the tone-map pass and the glow's bright pass divide the exposure by the luminance of the frame over `auto_exposure_scale`. The luminance is the average of the largest channel over the top left region of the frame, held between the range of the attributes. The goldens pin it as well.

The luminance steps from the last frame's towards this frame's at `auto_exposure_speed`, as Godot's does. A WorldEnvironment's `camera_attributes` also carries the depth of field, which the Camera3D sheet describes.

## Physical light units

With `rendering/lights_and_shadows/use_physical_light_units` enabled, each viewport scales `exposure_multiplier` by its camera’s normalization. CameraAttributesPhysical divides by aperture squared × shutter speed × (100 / sensitivity) × 1.2. CameraAttributesPractical multiplies by sensitivity / 3,072,007. A render without attributes applies no exposure correction, so raw sunlight can saturate the frame.

In a physical project the editor’s preview environment supplies default CameraAttributesPractical. When the preview yields to a WorldEnvironment, its attributes go away too, even if that WorldEnvironment has none.

Imported GLB lights take their energy from glTF intensity. In physical mode they also read the scene’s overrides for energy, colour, temperature and intensity. The last write to `light_intensity_lux` or `light_intensity_lumens` sets the same value.

Volumetric fog draws only in a Forward+ project, as in Godot. It scatters the exposed light times `light_volumetric_fog_energy`. Existing lightmaps read at the normalized exposure divided by `baked_exposure` when camera attributes apply. Lightmap baking, VoxelGI and SDFGI remain outside this coverage.
