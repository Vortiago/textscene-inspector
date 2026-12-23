# Translated templates carry listed edits of Godot's text

- Status: Accepted.

## Context

The translator reads Godot's RD and GLES3 shader templates from `packages/textscene-core/src/shaders/template/templateFiles.generated.ts`. Some of Godot's text is slow on the drivers this project runs on, where Godot never runs.

`light_shadow_compute` unrolls five PCF5 taps and thirteen PCF13 taps (`canvas.glsl:507-535`). Inlined into the light loop, these 18 taps make SwiftShader spill registers. The lit 2D rect shader of the translated dungeon took 3.5 s a frame on SwiftShader, and the perf job never saw the scene steady within 180 s (#2273). The same shader with one tap loop takes 2.1 s.

## Decision

**The translator reads a template through `templateText`, which replaces listed spans of Godot's text with text that draws the same pixels.**

- The generator removes comments from the bundled templates and keeps Godot's line numbers. The download checksums cover the original files. A user's shader enters the translator unchanged.
- Each edit matches an exact span of the bundled code. A Godot update that changes that span makes the read throw.
- An edit must keep Godot's arithmetic. The PCF loop adds `shadow_pixel_size * float(tap)` from `-reach` to `reach` in Godot's order, and divides by `2 * reach + 1`.
- An edit is for a driver cost that Godot's text causes. A behaviour difference is a translator fault, not an edit.

### Transparent canvas pixels

The built-in 2D lighting loop changes only RGB. For mix, add and subtract, the blend state
multiplies source RGB by source alpha. At exactly zero alpha the loop therefore has no effect
on the destination. The template tests alpha after the fragment shader and canvas modulation.
The fragment still reaches blending, and changing a texture or a uniform takes effect on the
next draw.

The test depends on the draw's blend factors. It excludes `light_only`, which changes alpha,
and a user's `light()`, which may read derivatives across neighbouring fragments. The shadow
atlas has one level. Sampling it at level zero keeps the read independent of derivatives when
neighbours take different branches.

## Consequences

- The dungeon's translated frame on SwiftShader falls from 2,233 ms to 1,633 ms, with the same pixels.
- `pnpm test:shaders:templates` compares the tokens and source positions of the bundled templates with Godot's files before the edits in `shaders/template/templateText.ts`.
