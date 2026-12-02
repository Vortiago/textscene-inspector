# The canvas light array is a uniform block uploaded once a render

- Status: Accepted.
- Related: ADR-0076 (Godot's shaders run through one transpiler), ADR-0093 (a program's storage buffers share one row texture).

## Context

The canvas template reads `light_array`, a `buffer` block in Godot's RD canvas (`canvas_uniforms_inc.glsl:150-170`). WebGL 2 has no storage buffers. Godot's own WebGL-class renderer, GLES3, declares the same array as a uniform block (`drivers/gles3/shaders/canvas_uniforms_inc.glsl:84`), uploads it once a render and binds it before each draw (`rasterizer_canvas_gles3.cpp:293-296`).

Each lit fragment reads several `light_array` texels for each light on its item, so the read is the unit cost of the light loop. On the translated dungeon at Godot's 1152x648 view, Godot's GLES3 canvas takes 127 ms of GPU time on llvmpipe. The translated draw took 338 to 361 ms with `texelFetch` from the row texture of ADR-0093, and 254 to 274 ms with the uniform block. On lavapipe through ANGLE's Vulkan backend, the order turns: 274 ms against 314 to 319 ms. The two software rasterisers disagree, so the choice follows Godot's renderer for the same platform.

## Decision

**The canvas `light_array` is a uniform block of `uvec4` slots, which a `UniformBlockNode` binds before each draw and uploads only when its words change.**

- The nodes handler leaves the block out of three's own uniform groups, and names it in each program it builds. The node binds the layer's buffer at a binding point above the points three binds.
- A render takes Godot's 256 lights (`renderer_canvas_render_rd.h:108`), or as many as one uniform block holds: 128 in WebGL 2's smallest block of 16 KiB.
- Each slot of the block loads once a scope into a variable, as three holds a texel.
- Every other storage buffer stays in the row texture of ADR-0093.

## Consequences

- The lit canvas program reads one fragment sampler less: `canvasFit.test.ts` counts 11 of 16 samplers and 8 of 12 uniform blocks.
- The light count follows the context, so the program key holds it.
- On a context whose uniform block holds less than 32 KiB, a render takes fewer lights than Godot's 256. The lights past them draw nothing.
