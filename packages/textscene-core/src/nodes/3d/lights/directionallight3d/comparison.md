---
type: DirectionalLight3D
category: 3D
status: limitation
fixture: unit-directional-light-3d.tscn
image: unit-directional-light-3d
renders_as: a THREE.DirectionalLight
---

# DirectionalLight3D

A sun-like light that lights every surface from one direction, down the node's local -Z. The previewer draws a `THREE.DirectionalLight` with Godot's shadow, fitted to the camera in one, two or four splits. Each shadow draws into its share of one atlas texture and fades out at `directional_shadow_max_distance`. Every lit surface samples that one texture, as in Godot, so eight shadowed lights take one texture unit. Only the instances on its `shadow_caster_mask` cast (`renderer_scene_cull.cpp:3143`). Its highlight scales by `light_specular`, as Godot's does. With `editor_only`, it lights the editor views and gives no light in the In-game mode, as Godot's game does (`light_3d.cpp:287-288`).

With `rendering/lights_and_shadows/use_physical_light_units` enabled, `light_temperature` (6,500 K by default) tints `light_color` in linear space. The sun lights surfaces and the sky at `light_energy` times `light_intensity_lux` (100,000 lux by default).

## Linting

<!-- lint:begin DirectionalLight3D -->
Strict parsing format-checks these `DirectionalLight3D` properties, plus 27 inherited from Light3D, 1 inherited from VisualInstance3D, 17 inherited from Node3D, 10 inherited from Node. A malformed value is always an **error**; a value that is merely outside a bound is an error only where Godot's setter refuses it, and a **warning** where only the property's inspector hint states the bound (ADR-0032).

| Property | Accepts | Out of range |
| --- | --- | --- |
| `directional_shadow_blend_splits` | true or false |  |
| `directional_shadow_fade_start` | float 0-1 | warning |
| `directional_shadow_max_distance` | float >= 0 | warning below |
| `directional_shadow_mode` | enum 0-2 (ORTHOGONAL/PARALLEL_2_SPLITS/PARALLEL_4_SPLITS) | warning |
| `directional_shadow_pancake_size` | float >= 0 | warning below |
| `directional_shadow_split_1` | float 0-1 | warning |
| `directional_shadow_split_2` | float 0-1 | warning |
| `directional_shadow_split_3` | float 0-1 | warning |
| `sky_mode` | enum 0-2 (LIGHT_AND_SKY/LIGHT_ONLY/SKY_ONLY) | warning |

| Rule | Reports | Severity |
| --- | --- | --- |
| `binary-resource-reference` (all nodes) | `binary-resource-reference` | info |
| `valid-node3d-visibility` (type-family match) | `valid-node3d-visibility` | error |
| `valid-directionallight3d-properties` | `directionallight3d-unused-splits` | info |
| `valid-light3d-scale` (type-family match) | `light3d-non-unit-scale` | warning |
<!-- lint:end -->

The linter warns (`resource-type-excluded-by-hint`) when `light_projector` holds a class its hint excludes, such as an `AtlasTexture`. Godot's editor never offers such a class, and the setter keeps it with a debug warning (`light_3d.cpp:204-213`).

The lenient parser reads the shadow mode, the three split offsets, the max distance, the pancake size, the fade start, `directional_shadow_blend_splits` and `sky_mode`. An absent, unparseable or non-finite value takes Godot's default. The defaults are four splits at 0.1, 0.2 and 0.5, no blending, and a fade from 0.8 of the distance. An out-of-range split offset or fade start reaches the renderer as written, as Godot's setter keeps it.

The shadow's soft edge takes the taps of the project's `rendering/lights_and_shadows/directional_shadow/soft_shadow_filter_quality`, with the same dither as Godot. It takes none at Hard, four at the default Soft Low and 32 at Soft Ultra. The filter reaches `shadow_blur` times the quality's radius in atlas texels: 1 at Hard, 2 at Soft Low and 4 at Soft Ultra. The radius also scales the shadow bias, as in Godot. The atlas is `rendering/lights_and_shadows/directional_shadow/size` texels square, 4096 by default. The previewer rounds the size up to a power of two, as Godot's editor does.

A shadowed light with a `light_angular_distance` and a `shadow_blur` above zero turns on Godot's directional soft shadows. Then each directional light with an angular distance searches its split for blockers. Its penumbra widens with the distance from the caster, as Godot's does. It also lights each surface with Godot's size term, which widens the lit side by `1 - cos` of the angle. Without the soft shadows, the light keeps the filter above and no size term.

`sky_mode` decides what the light reaches, as in Godot. A Sky Only light draws only its sun in the sky, and casts no shadow. A Light Only light lights surfaces and draws no sun in the sky.

`light_negative` makes the light subtract, on surfaces and in the sky's sun, as in Godot. `shadow_opacity` mixes the shadow towards unshadowed through three's `shadow.intensity`.

A user's lit spatial shader receives the shadow through Godot's own scene shader. It reads the same split rows, bias, taps, blend and fade from the same atlas. Its soft shadow searches the split for blockers, and the light passes through a surface that writes `SSS_TRANSMITTANCE_DEPTH`, as in Godot.

In a gl_compatibility project, every lit surface takes the light through Godot's GLES3 scene shader. The first shadowed light lights it in the base pass. Each later shadowed light lights it in a pass of its own. Both read Godot's split rows and the project's atlas size. They filter as Godot's GLES3 shader does: one tap at Hard and Soft Very Low, five up to Soft Medium, and 13 from Soft High. As in Godot's GLES3 shadow pass, each caster moves away from the light by the shadow bias. The receiver adds no depth bias.

A caster nearer the sun than a split's box casts into it. The depth pass flattens it onto the box when `directional_shadow_pancake_size` is above 0, as Godot's does. At a pancake size of 0 the box clips it, as in Godot. A gl_compatibility project flattens no caster at any pancake size, as Godot's GLES3 shadow pass does.

Godot draws the first eight visible directional lights in the scene and stops. A light past the eighth neither lights nor casts, here as in Godot. So at most eight directional lights cast a shadow.

## Known limitations

- **Editor only** The light-tinted billboard icon appears only in Godot's editor, and here it draws when the Gizmos toggle is on.
- **Approximated** Where four blended splits have offsets that do not rise, Godot draws a dark band and the previewer does not (#2246).
- **Approximated** The editor camera's clip planes follow the framing, so the shadow's splits and fade can end nearer or further than in Godot's editor.
