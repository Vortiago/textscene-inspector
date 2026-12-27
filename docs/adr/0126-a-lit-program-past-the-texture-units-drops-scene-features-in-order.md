# A lit program past the texture units drops scene features in order

- Status: Accepted.
- Related: ADR-0088 (specialisation constants), ADR-0106 (template edits).

## Context

WebGL 2 promises 16 texture units in a fragment program (`MAX_TEXTURE_IMAGE_UNITS`). Chrome gives 16 on Direct3D 11 and on Metal, and the reference harness gives 32. Godot's Vulkan devices give more units, and its Compatibility renderer has the same limit and no fallback (`config.cpp:112`).

A Forward+ program declares samplers for the sky radiance, the frame rows, the DFG table, the two shadow atlases and the material's maps. Each scene feature adds samplers (`directionalShadow.md`, "Texture units"). So under several features at once, a StandardMaterial3D with few maps needs more than 16. A program whose fragment stage passes the limit fails to link and draws nothing.

## Decision

**A Forward+ or Mobile program past the device's texture units builds again without scene features, in a fixed order, until it fits.**

- The nodes handler counts the samplers of both stages of each build against `renderer.capabilities.maxTextures`. three numbers the samplers of both stages in one sequence, and warns on each draw past that limit (r187 `WebGLTextures.js:572-586`). So a count of the fragment stage alone would bring that warning back. A build past the limit asks its material to drop features, then builds again.
- Screen-space reflection (SSR), indirect lighting (SSIL) and ambient occlusion (SSAO) drop first. The order: SSR, SSIL, SSAO, volumetric fog, decals, light projectors, area lights, reflection probes, positional soft shadows, then directional soft shadows. Each feature clears a specialisation constant that folds its textures out of the program.
- The material's own maps, the sky radiance, the frame rows, the DFG table, the shadow atlases and the lightmap stay. A program that no drop fits keeps the features it had before the fit. It fails to link where one stage passes that stage's own limit, as in Godot's Compatibility renderer. Because its fit puts back what it dropped, a separate-specular program that cannot fit takes no feature from the colour program.
- A scene with no visible reflection probe folds the probe loop out (`scene_forward_mobile.glsl:1770`). So a probe costs a unit only where a scene holds one. Godot's Mobile renderer folds the loop for each instance that pairs with no probe (`render_forward_mobile.cpp:2369`), so here an instance far from every probe keeps the loop and its unit.
- A material remembers its drops for each combination of shown features, lightmap and positional light loops. Removing the last omni or spot light can free the shadow atlas sampler. A program that now fits can keep its screen effects.
- Once a program fits, the previewer warns once for each set of features that the material drops. The warning names those features and the limit. The shader package logs nothing.
- A gl_compatibility program has no feature to drop, so it fails as Godot's does.

## Consequences

- A device with the units a program needs draws every feature. At 32 units, the harness drops SSR only from a material that reads nearly every map under every Forward+ feature of Godot 4.6.3.
- On a 16-unit device, a heavy scene draws each material lit, without the features that material dropped. A material that fits keeps every feature.
- The first program past the limit builds once more for each set of features it drops. The next draw compiles the fitted program under its own key, once for each set of shown features.
- When the scene's first visible reflection probe shows or its last one hides, each lit program compiles again under its new key, as it does for the scene's first decal.
- A skinned, blend-shape or MultiMesh draw also reads samplers in its vertex stage, so it can drop a feature that its GPU could draw.
- The normal-roughness prepass runs while the Environment turns on SSR, SSIL or SSAO, even when every material drops them.
- Each render that a caller of the shader package passes to `specialiseSpatial` states `holdsReflectionProbes`. A render without it fails to type-check, and `specialiseSpatial` throws on it. A program that `specialiseSpatial` has not specialised folds the probe loop, as it folds every scene feature, and the package guide says so.
