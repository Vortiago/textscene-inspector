# The canvas light array is a uniform block uploaded once a render

- Status: Accepted.
- Related: ADR-0076 (Godot's shaders run through one transpiler), ADR-0093 (a program's storage buffers share one row texture).

## Context

The canvas template reads `light_array`, a `buffer` block in Godot's RD canvas (`canvas_uniforms_inc.glsl:150-170`). Under ADR-0093 the translator read it from the row texture with `texelFetch`, and pointed every texture node of every lit program at the layer's texture before each draw. On the translated dungeon that write took about 21 ms of a 54 ms scene draw on lavapipe. Godot's GLES3 canvas declares the same array as a uniform block (`drivers/gles3/shaders/canvas_uniforms_inc.glsl:84`), uploads it once a render and binds it before each draw (`rasterizer_canvas_gles3.cpp:293-296`).

## Decision

**The canvas `light_array` is a uniform block of `uvec4` slots, which a `UniformBlockNode` binds before each draw and uploads only when its words change.**

- The nodes handler leaves the block out of three's own uniform groups, and names it in each program it builds. The node binds the layer's buffer at a binding point above the points three binds.
- A render takes Godot's 256 lights (`renderer_canvas_render_rd.h:108`), or as many as one uniform block holds: 128 in WebGL 2's smallest block of 16 KiB.
- Each slot of the block loads once a scope into a variable, as three holds a texel.
- Every other storage buffer stays in the row texture of ADR-0093.

## Consequences

- The lit canvas program reads one fragment sampler less: `canvasFit.test.ts` counts 11 of 16 samplers and 10 of 12 uniform blocks.
- The light count follows the context, so the program key holds it.
- On a context whose uniform block holds less than 32 KiB, a render takes fewer lights than Godot's 256. The lights past them draw nothing.
