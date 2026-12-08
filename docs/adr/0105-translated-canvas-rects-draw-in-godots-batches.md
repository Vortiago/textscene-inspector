# Translated canvas rects draw in Godot's batches

- Status: Accepted. Amended by ADR-0110: a draw reads its light list from `Params`, so items of other light lists draw apart.
- Amends: ADR-0101 (the canvas light array is a uniform block uploaded once a render). Its per-draw light indices go.

## Context

Godot's RD canvas adds an item's instances to the batch before it while nothing breaks the batch, and draws each batch in one call (`renderer_canvas_render_rd.cpp:2190-2470`). The breaks are the clip owner, the material, the lighting, the command type and the texture state. A polygon or a mesh always starts a new batch (`:2611`, `:2740`). Each instance carries its own light indices in `varying_C`, which the light loop reads (`canvas.glsl:339`).

Each translated item drew alone: the dungeon took 308 draws a frame where Godot takes far fewer. A draw that is one item can read its lights from a uniform, which ADR-0101 chose. A batch of several items cannot.

## Decision

**A run of translated rect draws that joins under Godot's batch breaks draws as one instanced draw, and each instance reads its lights from `varying_C` as Godot does.**

- The batching runs after three sorts its transparent list. A run whose items join is a **joined batch**. From the next frame, its first member draws the batch's geometry and the others leave the list. three uploads only a geometry it lists, so the first member carries it.
- Two members join when the Godot material, the program, the canvas frame, the canvas modulate, the lights, the texture values and the block words are the same. The canvas's own `CanvasData` block and the shadow atlas are one for every item of the canvas, so they never break a batch.
- A texture no caller sets binds one placeholder of its type, so an unset texture never breaks a batch.
- A row store with no writer binds one texture of zeros, as Godot binds its default buffer (`:2297`). Each store keeps its own sampler.
- The batch copies a member's records only when they change, and allocates nothing a frame.

## Consequences

- The translated dungeon draws 218 times a frame instead of 308, with the same pixels. On a Galaxy S25 Ultra it draws 275 times a frame against 482 to 560, and the frame CPU time falls from 10.7 to 12.6 ms to 9.9 ms (#2305, #2308, #2340).
- The flat-varying index costs more on a software rasteriser, in Godot too. Lavapipe gathers each light-row load per lane, so the dungeon's GPU time at 1152x648 rises from about 170 to 240 ms.
- Godot's own RenderingDevice pays the same on lavapipe: a full-screen loop of 8 lights takes 15.4 ms with the flat-varying index against 2.3 ms with a uniform one.
- Godot reads `light_array` from a storage buffer (`canvas_uniforms_inc.glsl:167`), about 30% faster there than a uniform block. WebGL 2 has no storage buffers, so the template reads a uniform block (#1788).
- Per-frame garbage on the dungeon falls from 508 KiB to 415 KiB.
