# Translated canvas texture flips ride Godot's unused Params word

- Status: Accepted.

## Context

WebGL stores a render target's texture bottom-up, so three flips each read of one. three r187 gives every `TextureNode` a flip uniform in its per-object group (`TextureNode.js:416-436`). The WebGL node handler updates and binds every group of a material on each draw, so each translated canvas draw paid three or four uniform updates and a block bind for its flips. Godot binds nothing per draw past its push constant `Params` (`canvas_uniforms_inc.glsl:51-71`).

## Decision

**A translated canvas draw writes the flips of its colour, normal, specular and light atlas textures as bits of `Params.pad0`, which Godot leaves unused (`canvas_uniforms_inc.glsl:55`).**

- Bit `n` flips the `n`th texture the batch binds, in that order. The binding sets a bit with three's own test for a bottom-up texture.
- Each template texture reads its flip from that bit, so the canvas templates read no uniform of three's per-object group.
- The flip word is a block word, so two draws whose textures flip differently do not join a batch. Their textures already differ.

## Consequences

- The lit dungeon's scene draw CPU time on lavapipe falls from 15.5 ms to 13.6 ms a frame, and the unlit one from 10.0 ms to 9.0 ms, with the same pixels.
- The lit quad leaves a user's shader 9 of 12 fragment uniform blocks instead of 8.
- The first region of a program's row store stays at row 0 whatever the store lays out, so its fetches add a constant. The canvas attributes and points variants then read no uniform of three's per-object group, and neither does the spatial vertex stage.
- A region of `FrameRows` moves when a buffer before it grows, so its first row stays a uniform.
- Godot's viewport is its render target, so its rasteriser and `gl_FragCoord` need no uniform for it. The previewer draws a viewport into part of a larger target, so the viewport's place in the target is a uniform of three's render group, beside `screenSize`.
