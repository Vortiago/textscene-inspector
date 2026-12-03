# A fog shader adds into its density maps as a texel pass

- Status: Accepted.
- Related: ADR-0076 (Godot's shaders run through one transpiler), ADR-0098 (a particles shader steps as one point pass drawn once per texel).

## Context

Godot runs a FogVolume's fog shader through `environment/volumetric_fog.glsl`, a compute shader. It dispatches the shader once for each volume over the froxels the volume covers (`fog.cpp:660-786`). Each invocation adds into three `r32ui` 3D images, `density_only_map`, `emissive_only_map` and `light_only_map`, with `imageAtomicAdd` and `imageAtomicOr` at its own froxel. The process template, `volumetric_fog_process.glsl`, then lights those maps, filters them and integrates them along each view ray.

WebGL 2 has no compute shader, no image and no atomic. A fragment writes only its own texel of its target.

## Decision

**The package lowers the density stage to a texel pass: the fragment at a texel runs the invocation whose own texel it is. The previewer's light pass reads the maps the pass writes.**

- A stage lowers to a texel pass when it adds into an image, and every load, store and atomic of an image addresses one held address that comes from the invocation id. The pass holds each image in a local read from its texture before it runs. A load reads the local, a store sets it, and an atomic returns the local and then updates it.
- The stage's `r32ui` images share one `RGBA32UI` texture as lanes, so one draw writes the three maps. The lowering refuses an image of another format, which the density stage does not use.
- The texture is a 2D atlas of the images' layers, so one draw covers every layer of a dispatch. The atlas has `ceil(sqrt(depth))` layers in a row.
- A fragment whose invocation lies outside the dispatch, rounded up to whole groups of 4 as `compute_list_dispatch_threads` rounds, keeps its texel.
- The pass reads a copy of its images. `FogDensityMaps` keeps two targets that hold the same texels. A volume draws only the tiles of its own froxels into one, reading the other, and then copies those tiles back.
- A FogMaterial runs the shader text Godot generates for it (`fog_material.cpp:146`). Any other material, and a fog shader the translator refuses, runs Godot's default fog shader (`fog.cpp:265`, `fog.cpp:674-684`).
- `FogDensityMaps` loads with the fog shader translator, so a scene with no FogVolume loads no density code. The light pass reads one empty texel and no layers in a frame with no FogVolume.
- The previewer keeps its own light, filter and integrate GLSL in `r3f/fog/volumetricFogShaders.ts`. It reads the maps in place of the FogVolumes it summed before. Its rows count from the bottom, so it flips the maps' rows.

## Consequences

- One shader path fills a FogVolume, for a FogMaterial, a fog shader and the default alike. The previewer has no second density path.
- Each volume costs one draw over its own froxels and one copy of them each frame that the fog redraws. An orbit over `unit-fog-volume.tscn` takes the same frame time as summing the volume inline in the light pass did (`fog-volume-orbit` in `scripts/perf/budgets.json`).
- A fog shader that reads `TIME` redraws the fog each frame that `TIME` moves (`fog.cpp:788`). A stopped clock lets the fog settle.
- The light pass is not Godot's process template. It lights one froxel as `volumetric_fog_process.glsl:300-690` does, and it scatters an AreaLight3D's light as Godot 4.7.2 does, which 4.6.3's template cannot. The process template moves into the package after #1455 ports the omni and spot light data it reads.
