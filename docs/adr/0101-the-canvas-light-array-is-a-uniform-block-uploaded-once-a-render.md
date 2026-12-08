# The canvas light array is a uniform block uploaded once a render

- Status: Accepted. Amended by ADR-0105, and by ADR-0110: every translated canvas draw reads its light list from `Params`.
- Related: ADR-0076 (Godot's shaders run through one transpiler), ADR-0093 (a program's storage buffers share one row texture).

## Context

The canvas template reads `light_array`, a `buffer` block in Godot's RD canvas (`canvas_uniforms_inc.glsl:150-170`). WebGL 2 has no storage buffers. Godot's own WebGL-class renderer, GLES3, declares the same array as a uniform block (`drivers/gles3/shaders/canvas_uniforms_inc.glsl:84`), uploads it once a render and binds it before each draw (`rasterizer_canvas_gles3.cpp:293-296`).

Each lit fragment reads several `light_array` texels for each light on its item, so the read is the unit cost of the light loop. On the translated dungeon at Godot's 1152x648 view, Godot's GLES3 canvas takes 127 ms of GPU time on llvmpipe. The translated draw took 338 to 361 ms with `texelFetch` from the row texture of ADR-0093, and 254 to 274 ms with the uniform block. On lavapipe through ANGLE's Vulkan backend, the order turns: 274 ms against 314 to 319 ms. The two software rasterisers disagree, so the choice follows Godot's renderer for the same platform.

## Decision

**The canvas `light_array` is a uniform block of `uvec4` slots, which a `UniformBlockNode` binds before each draw and uploads only when its words change.**

- The nodes handler leaves the block out of three's own uniform groups, and names it in each program it builds. The node binds the layer's buffer at a binding point above the points three binds.
- A render takes the lights of GLES3's rule (`rasterizer_canvas_gles3.cpp:2776-2780`): 256 when a uniform block holds 64 KiB, and 64 below that. The item light cap budgets the same count, so a light past it drops from every item.
- Each slot of the block loads once a scope, as three holds a texel.
- Every other storage buffer stays in the row texture of ADR-0093.
- A rect or primitive draw reads its item's light indices from a one-slot uniform block of the draw, not from the instance's flat `varying_C` (`canvas.glsl:131, 339`). This departs from Godot's instanced layout, and follows Godot's own `params.lights` of a non-instanced draw (`canvas.glsl:54`). An attributes draw keeps `params.lights`.

Godot's RD canvas batches the instances of several items in one draw, so each instance carries its lights. Each of our draws is one item, so every instance of a draw holds the same lights. An index that comes from a flat varying makes the compiler treat each `light_array` load as one gather for each pixel. With the index from a uniform, one full-screen Sprite2D under 15 lights on lavapipe, with one thread, takes 160 ms instead of 323 ms, against Godot's 161 ms. The translated dungeon takes 629 ms instead of 1,179 ms, against Godot's 627 ms. On llvmpipe through ANGLE's GL backend, the Sprite2D scene drops from about 250 ms to about 97 ms. On SwiftShader it saves 8%.

## Consequences

- The lit canvas program reads one fragment sampler less: `canvasFit.test.ts` counts 11 of 16 samplers and 7 of 12 uniform blocks left to a material.
- The light count follows the context, so the program key holds it.
- A lit rect draw binds one more uniform block, which takes one of the 12 a fragment stage may read and uploads only when the item's lights change.
- On a context whose uniform block holds less than 64 KiB, a render takes 64 lights, as Godot's GLES3 renderer does, against the 256 of Forward+.
- On lavapipe with one thread, the translated dungeon at 1275x856 draws in a median 669 ms against Godot's 638 ms. WebGL 2 has no `textureGather`, so each shadow tap of `texture_shadow` (`canvas.glsl:392-397`) takes two `textureLod` fetches where Godot takes one gather. With one fetch a tap, the draw takes 606 to 635 ms. WebGPU (#1788) removes this cost.
