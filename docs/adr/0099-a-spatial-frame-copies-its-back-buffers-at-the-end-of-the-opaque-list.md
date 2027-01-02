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

**The first sentinel collects the visible readers. The last one supplies the copies to the alpha pass.**

- The last sentinel blits the frame's colour into level 0 of the screen copy, in Godot's row order, so a level of an odd height boxes the rows Godot's boxes. A multisampled frame resolves into a target of its own first, as WebGL 2 resolves only into an equal rectangle. Each later level is Godot's `copy.glsl` mipmap pass, lowered, drawn into a scratch target and copied into the level, as WebGL cannot read one level of a texture while it draws another.
- The same sentinel blits three's depth into a depth texture of the frame's format, then copies it into Godot's R32F with `copy.glsl`'s `MODE_SIMPLE_COPY_DEPTH` pass (`copy_effects.cpp:495-530`). A read turns three's depth into Godot's, `1 - d`.
- The first sentinel reports visible readers of the normal and roughness to the depth prepass. The effects layer reports its active readers before the opaque list starts. The depth prepass runs next, then the screen-space effects, before the first opaque surface draws in colour. The order holds when edits mount the layers in a different order.
- The prepass's `encode24` reads Godot's best-fit normal table, which `best_fit_normal.glsl` fills once for each renderer through the compute passes (`render_forward_clustered.cpp:5050-5085`).
- A surface's depth and normal-roughness prepass variants read Godot's defaults, not the copies. Godot's depth prepass binds no render buffers (`render_forward_clustered.cpp:2105`). A read of the last frame's copy there would feed the frame back into itself.
- A read with an anisotropic hint takes the GPU's sampler of the stored buffer, as no hand filter matches the GPU's anisotropic footprint. Every other read fetches texels and filters them by hand, so the stored filter does not change it. Each buffer takes its stored sampler, with the project's anisotropy (`material_storage.cpp:2454-2500`), from the readers of that buffer the camera sees.
- The screen and depth copies run only for visible readers, including points and lines. Each texture keeps its identity across sizes. A normal-roughness read takes the current texture at draw time, so a binding made before a render follows a new size, viewport or set of readers. Each nested render keeps its own bindings. Until the sentinels mount, a reader gets Godot's defaults. The copies and the normal-roughness draw skip three's transmission target.
- A refracting Godot material samples the screen copy in the alpha pass (`material.cpp:1821-1834`). It sees the opaque list with SSAO, SSIL and SSR already applied (`render_forward_clustered.cpp:2330-2338`). Three's separate transmission target for native materials draws before that list, without the screen-space effects.
- A spatial shader that reads a back buffer with `textureProj`, `textureProjLod` or `textureProjGrad` is refused in Forward+. Godot passes only `.xy` of the coordinate (`shader_compiler.cpp:1362`), so the GPU compiler refuses Godot's GLSL.

### Depth and normal-roughness

Forward+ draws the normal-roughness variant when SSAO, SSIL, SSR or a visible shader reads the buffer
(`render_forward_clustered.cpp:1893-1905`). Without a reader or during reflection probe capture, it draws
only depth. Turning off the depth prepass disables both writes unless a visible stencil surface forces the pass
(`render_forward_clustered.cpp:2080`). A shader with no buffer reads the flat default.

On a single-sample frame the world owns one float depth texture, with stencil when needed.
The prepass target attaches it beside its RGBA8 colour. The world clears depth once.
The prepass then clears only its colour and draws each surface with `MODE_RENDER_NORMAL_ROUGHNESS`.
A classic three.js material draws only its depth. The colour pass can test the same depth with `EQUAL`.
A resize, a stencil change or world disposal releases the prepass target. Only the world can free its depth.
This uses one colour output per program and needs no depth blit.

WebGL 2 cannot read individual samples of multisampled depth. With MSAA the prepass draws the
normal-roughness variant at each sample location, resolves depth and normal-roughness together
(`resolve.glsl`) and draws depth into the multisampled world separately. The effects and the shaders
read the same resolved normal-roughness texture. Only an anisotropic read needs a copy with its own sampler.

### Depth for proximity fade

A generated proximity fade samples the nearest depth at `SCREEN_UV` and level zero (`material.cpp:1087,1852`).
Refraction can move the sample (`material.cpp:1823`). A user shader can read any pixel.

Forward+ can limit the depth blit when every visible depth reader is a generated proximity fade with a known vertex transform.
The generator identifies the transform before compilation. Matching shader text gives no such guarantee.
Each draw of the view projects the current vertices into framebuffer rows.
The bounds include the billboard basis, float rounding, edge samples and adjacent fragment invocations.
A cull margin can keep a mesh in the draw list after its last triangle leaves the view.
When every depth reader misses the frame, the previewer skips both the depth blit and the conversion.
The source and destination rectangles match so WebGL can resolve the samples.
One draw converts the depth in all these rectangles to R32F (`copy_effects.cpp:495-530`).
The vertex shader reads up to 16 rectangles from uniforms and draws two triangles per rectangle.
For the full view the first triangle covers the target.
The same program draws both cases without vertex attributes, so the renderer can replay the full view.

An unknown reader, an uncertain bound or a stage capture requires the whole frame.
The previewer also blits the full frame if projection exceeds its budget or the rectangles total at least 75% of the frame.

Before the first partial multisample resolve, the previewer reads three rows of a depth ramp from the GPU.
A full blit fills all three rows. The previewer clears the last two rows.
The depth values in the first row must increase within the expected range.
A partial blit must match the first row exactly in columns 3 through 11 of the middle row.
Both sides of the rectangle and the last row must stay clear.
If any check fails, the previewer uses full blits for that depth format and sample count.
The result lasts until the WebGL context changes.

## Consequences

- WebGL 2 reads no multisampled texture. So a multisampled depth copy takes one sample of each pixel, where Godot averages the samples (`resolve.glsl:44-49`).
- An external host that supplies a renderbuffer for depth needs a separate depth draw. A host that installs only `createBackBuffers` can still supply normals to the alpha pass. For one draw, install `createDepthPrepass` too and give the single-sample target a depth texture.
- three keeps one sampler on a texture, and WebGL 2 has no texture view. So when anisotropic reads of one buffer in a frame both repeat and clamp, the frame copies a clamped twin of that buffer, every screen level included, and the clamped reads bind the twin. Godot binds a sampler per uniform at no copy. A frame that reads each buffer with one wrap copies no twin. A clamped uniform that the shader reads only through `textureLod`, `texelFetch` or `textureGather` still counts, so its frame copies a twin that no read samples.
- A GPU with no linear filter of float textures (`OES_texture_float_linear`) reads the depth copy's anisotropic hint as nearest.
- An explicit-gradient read (`textureGrad`) with an anisotropic hint reads as trilinear in Chromium's ANGLE over lavapipe, where Godot's lavapipe filters it anisotropically.
