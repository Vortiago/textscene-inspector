# A spatial frame copies its back buffers at the end of the opaque list

- Status: Accepted.
- Related: ADR-0076 (Godot's shaders run through one transpiler), ADR-0094 (the directional atlas reads Godot's depth from a stored depth).

## Context

A spatial shader reads three back buffers through uniform hints: the screen (`hint_screen_texture`), the depth (`hint_depth_texture`) and the normal and roughness (`hint_normal_roughness_texture`). Forward+ renames each to `color_buffer`, `depth_buffer` or `normal_roughness_buffer` (`shader_compiler.cpp:926-940`).

- After the opaque pass and the sky, Godot copies the screen into a texture with a mip chain and the depth into an R32F texture, when a surface it draws reads them (`render_forward_clustered.cpp:1157-1165, 2330-2350`).
- Its depth prepass writes the normal and roughness when a surface reads them (`render_forward_clustered.cpp:1893-1905`).
- The alpha pass binds the copies. A read before any copy finds Godot's defaults: black, a depth of the half float 1.0, and a flat normal (`render_forward_clustered.cpp:3493-3523`).

three draws a scene in one call, with no hook between its opaque and transparent lists.

## Decision

**Sentinels at the two ends of three's opaque list draw the back buffers (`createBackBuffers`).**

- The last sentinel blits the frame's colour into level 0 of the screen copy. Each later level is Godot's `copy.glsl` mipmap pass, lowered, drawn into a scratch target and copied into the level, as WebGL cannot read one level of a texture while it draws another.
- The same sentinel blits three's depth into a depth texture of the frame's format. A read turns three's depth into Godot's, `1 - d`.
- The first sentinel draws the normal-roughness prepass into a target of its own. A translated surface draws its template's depth variant with `MODE_RENDER_NORMAL_ROUGHNESS`. The previewer gives a basic or standard material its own program with the prepass chunk.
- A surface's depth and normal-roughness prepass variants read Godot's defaults, not the copies. Godot's depth prepass binds no render buffers (`render_forward_clustered.cpp:2105`). A read of the last frame's copy there would feed the frame back into itself.
- Each pass runs only while a surface the camera sees reads its buffer. The textures stay the same objects at every size, so a binding made before a render reads that render's copy.
- A spatial shader that reads a back buffer with `textureProj`, `textureProjLod` or `textureProjGrad` is refused in Forward+. Godot passes only `.xy` of the coordinate (`shader_compiler.cpp:1362`), so the GPU compiler refuses Godot's GLSL.

## Consequences

- The depth copy has the frame's depth format, DEPTH24 or DEPTH24_STENCIL8, not Godot's R32F. A blit copies only between equal formats.
- WebGL 2 reads no multisampled texture. So a multisampled depth copy takes one sample of each pixel, where Godot averages the samples (`resolve.glsl:44-49`).
- The normal-roughness prepass draws the opaque surfaces a second time, after the depth prepass. Godot writes both in one pass, through multiple render targets, which three's node materials do not draw.
- A back buffer stored nearest filters by hand, so an anisotropic filter hint reads as plain mip filtering.
- A multisampled frame draws the normal-roughness prepass with one sample, where Godot resolves its samples.
- In the previewer, a frame with screen-space reflection or ambient occlusion and a `hint_normal_roughness_texture` read draws two normal-roughness prepasses. One pass for both waits for the screen-space effects to run through the template.
