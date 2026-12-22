# A lit program past the texture units drops scene features in order

- Status: Accepted.
- Related: ADR-0088 (specialisation constants), ADR-0106 (template edits).

## Context

WebGL 2 promises 16 texture units in a fragment program (`MAX_TEXTURE_IMAGE_UNITS`). Chrome gives 16 on Direct3D 11 and on Metal, and the reference harness gives 32. A Forward+ program of a StandardMaterial3D with no map reads 8 units in a scene that shows no feature: the sky radiance, the frame rows, the DFG table, the two shadow atlases and three maps. Each scene feature adds units, so the same program reads 22 under every feature and 24 with a lightmap. A program past the limit fails to link and draws nothing. Godot's Vulkan devices give more units, and its Compatibility renderer has the same limit and no fallback (`config.cpp:112`).

## Decision

**A Forward+ program that declares more samplers than the device has texture units builds again without scene features, in a fixed order, until it fits.**

- The nodes handler counts the samplers of both stages of each build against `renderer.capabilities.maxTextures`, as three gives each sampler of a program its own unit. A skinned or MultiMesh draw reads one in its vertex stage. A build past the limit asks its material to drop features, then builds again.
- The order: SSR, SSIL, SSAO, volumetric fog, decals, light projectors, area lights, reflection probes, the soft shadows of omni and spot lights, then the soft shadows of suns. Each feature clears a specialisation constant that folds its textures out of the program.
- The material's own maps, the sky radiance, the DFG table, the shadow atlases and the lightmap stay. A program that does not fit with every feature dropped fails, as in Godot's Compatibility renderer.
- A scene with no reflection probe folds the probe loop out, as Godot's mobile `sc_reflection_probes` does (`scene_forward_mobile.glsl:1770`). So a probe costs a unit only where a scene holds one.
- A material keeps what it dropped for each set of shown features and lightmap, so its next program of that render builds without them. Once a program fits, the material logs one warning that names the features and the limit.
- A gl_compatibility program has no feature to drop, so it fails as Godot's does.

## Consequences

- A device with the units a program needs draws the same pixels as before. At 32 units, the harness drops SSR only from a material that reads nearly every map under every feature.
- On a 16-unit device, a heavy scene draws each material lit, without the effects that material dropped. A material that fits keeps every effect.
- The first program past the limit builds once more for each step of the drop. The next draw compiles the fitted program under its own key, once for each set of shown features.
- The normal-roughness prepass still runs while another material reads SSR or SSAO.
