# Godot's shadow passes live in the shader package behind plain calls

- Status: Accepted.
- Related: ADR-0072 (Godot's shaders are one module that imports only three), ADR-0076 (Godot's shaders run through one transpiler), ADR-0094 (the directional atlas reads Godot's depth from a stored depth).

## Context

Godot draws every shadow caster with its own material's shadow pipeline. A spatial shader's `vertex()`, its alpha scissor and its alpha hash move or cut its shadow and its depth prepass, and `POINT_SIZE` sizes a point caster (`render_forward_clustered.cpp:4079-4119`, `scene_forward_clustered.glsl`). The sun's splits and the omni and spot slots of the positional atlas lived under `r3f/`, behind React components. An app that renders a scene with three alone, and no React, could not draw Godot's shadows.

## Decision

**The shadow passes, the atlases and the fits live in `shaders/shadows/`. A plain three.js app reaches them through `installGodotShading` and four calls. The previewer adds its own parts through internal hooks.**

- `declareSunShadow` and `declarePositionalShadow` declare a light's shadow on the light.
- `castGodotShadows(object)` makes each translated surface of `object` cast with its template's depth variant. A surface that casts nothing in Godot is left out of the pass. Every other caster shares one depth material, as in Godot (`render_forward_clustered.cpp:4109-4119`).
- `fitGodotShadows(scene, camera, atlas, tickMsec)` fits the sun's splits and the positional slots before each render. `installGodotShading(renderer)` wraps three's shadow pass once.
- `setShadowPassHooks`, which the package does not export, lets the previewer time the pass, count its draws, write what its classic lit programs read and give its classic depth materials. A plain app keeps the default hooks: no timing, and no shadow from a caster without a depth variant.
- GLSL text stays in `r3f/` (ADR-0076): the classic lookups, the hand-written classic depth materials and the stored-depth probe.

## Consequences

- The plain three page draws sun, omni, spot and Dual Paraboloid shadows with all four caster kinds, and its end-to-end test compares each with Godot.
- `shaders/` imports `@textscene/utils` for its logger and `truncate` (ADR-0072).
- A light that leaves its scene lets go of its shadow and its hold on the atlas.
- In a plain app, a caster without a depth variant casts no shadow into the atlases. Godot never draws a mesh that is no Godot material, and three's depth would write an inverted atlas depth.
