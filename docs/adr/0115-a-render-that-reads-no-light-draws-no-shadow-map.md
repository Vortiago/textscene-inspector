# A render that reads no light draws no shadow map

- Status: Accepted.

## Context

Godot draws the shadow map of every shadowed light in view, whether a drawn surface reads it or not. The editor adds a shadowed preview sun to any scene without a DirectionalLight3D, so a scene of unshaded shaders draws a sun shadow that no pixel reads. On lavapipe, `unit-spatial-shader-unshaded.tscn` spent 25.5 of its 37.5 ms of GPU time a frame in that pass (Record run, Shadows step).

A shader feature a shader does not use is already compiled out: the translator ports Godot's usage defines and `sc_*` specialisation constants, and the back-buffer passes read the materials' usage record (`buffersRead.ts`).

## Decision

**The shadow pass of a render draws only when a surface in that render's list reads light, or a reader of the scene's maps, such as the fog volumes, reads them.**

- A material reads light unless it is one of three's unlit materials or a translated `render_mode unshaded` material, which marks itself unlit as it compiles (`unlitMaterials.ts`). A material the module does not know of counts as a reader.
- The pass reads the list three took for the render, recorded as three's render takes it. A render whose list the pass never saw taken draws its maps.
- Three's background and the sky, which have no parent or carry the engine-draw flag, read no light.

## Departures from Godot

- Godot draws every shadow map in view. A render with no lit surface and no map reader draws none. Reason: nothing reads that map. Cost: none; the pixels are the same.

## Consequences

- `unit-spatial-shader-unshaded.tscn` on lavapipe: a frame falls from 45.4 to 17.5 ms, GPU from 37.5 to 13.2 ms, and draws from 20 to 8.
- Godot's monitor counts each shadow draw as an object. A frame that skips the pass counts none.
- Two budget scenes, a plain unshaded and a plain lit shader, hold the steps such a scene runs: a pass for a feature that neither uses fails `pnpm test:perf`.
- Measured as no lever: the screen-space effect and back-buffer sentinels with no effect on and no buffer read. A build without them showed no change outside the run-to-run spread, so their per-frame check stays.
