# Translated templates carry listed edits of Godot's text

- Status: Accepted.

## Context

The translator reads Godot's RD shader templates unchanged (`templateFiles.generated.ts`). Some of Godot's text is slow on the drivers this project runs on, where Godot never runs.

`light_shadow_compute` unrolls five PCF5 taps and thirteen PCF13 taps (`canvas.glsl:507-535`). Inlined into the light loop, these 18 taps make SwiftShader spill registers. The lit 2D rect shader of the translated dungeon took 3.5 s a frame on SwiftShader, and the perf job never saw the scene steady within 180 s (#2273). The same shader with one tap loop takes 2.1 s.

## Decision

**The translator reads a template through `templateText`, which replaces listed spans of Godot's text with text that draws the same pixels.**

- Each edit holds Godot's exact text. A Godot update that changes that text makes the read throw, so no edit applies to text it was not written for.
- An edit must keep Godot's arithmetic. The PCF loop adds `shadow_pixel_size * float(tap)` from `-reach` to `reach` in Godot's order, and divides by `2 * reach + 1`.
- An edit is for a driver cost that Godot's text causes. A behaviour difference is a translator fault, not an edit.

## Consequences

- The dungeon's translated frame on SwiftShader falls from 2,233 ms to 1,633 ms, with the same pixels.
- `templateFiles.generated.ts` stays Godot's text. The edits are in `shaders/template/templateText.ts`.
