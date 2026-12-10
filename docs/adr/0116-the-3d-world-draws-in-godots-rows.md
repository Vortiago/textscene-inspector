# The 3D world draws in Godot's rows

- Status: Accepted
- Related: ADR-0052 (MSAA never comes from the drawing buffer), ADR-0057 (the 2D canvas draws
  through a y-down frame), ADR-0061 (every 3D frame draws through the half-float scene buffer).

## Context

Godot's main view stores the top row of the image on row 0 of its Vulkan target
(`renderer_scene_render_rd.cpp:1348`, `render_scene_data_rd.cpp:82-85`). WebGL stored the world
bottom row first. A multisampled edge covers a pixel by the sample locations of that pixel, and the
standard 4x locations are not symmetric in y. A WebGL frame therefore covered each edge pixel with
the pattern mirrored in y. A SubViewport with 4x MSAA showed 212 px over 2/255 against Godot, up to
74/255.

Every reader of a world buffer also converted rows: the post-process chain, the screen-space
effects, the back buffers, the fog volume and the shadow dither each carried its own flip.

## Decision

Every render of a 3D world draws in Godot's rows.

- `renderInGodotRows` negates the clip y row of the camera's projection for the length of
  `gl.render`, and its inverse with it. The root `Compositor` and each SubViewport
  `OffscreenViewportPass` draw through it.
- `installGodotRowFaces` flips the front face of each draw through a camera whose projection
  element 5 is negative, so culling keeps its sense. It wraps the renderer's own draw and material
  state, because three.js is a peer dependency of the renderer package and takes no patch. Three's
  background plane keeps its face, because its vertex shader writes clip positions directly.
- One rule answers whether a render draws Godot's rows: the camera's projection element 5 is
  negative (`drawsGodotRows`). A translated shader reads it from `cameraProjectionMatrix`, a GLSL
  pass from `godotFramebufferRows`, and CPU code from the camera.
- CPU code that ports Godot's projection takes `uprightProjection`: the projection the camera has
  outside the render.
- Every target of the world, its prepass buffers and the post-process chain store Godot's rows.
  No reader converts rows. The tone map writes the drawing buffer bottom row first, the one
  place that converts.
- Reflection probe captures and shadow maps keep the upright camera, as Godot's do
  (`render_forward_clustered.cpp:2762`).

## Consequences

The MSAA sample pattern matches Godot's, and the per-reader flips are gone. A new pass that writes
clip positions directly, inside a world render, must not cull by face. A new reader of a world
buffer reads it as Godot does, with no row conversion.
