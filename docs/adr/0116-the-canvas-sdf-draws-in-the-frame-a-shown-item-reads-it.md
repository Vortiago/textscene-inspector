# The canvas SDF draws in the frame a shown item reads it

- Status: Accepted.

## Context

A canvas shader reads the canvas SDF with `texture_sdf`, `texture_sdf_normal`, `sdf_to_screen_uv` and `screen_uv_to_sdf`. Godot draws the SDF of a viewport in `render_sdf` and `render_target_sdf_process` (`renderer_canvas_render_rd.cpp:1212-1274`, `texture_storage.cpp:4272-4345`): it writes each occluder with `sdf_collision`, a LightOccluder2D or a tile's, into an R8 target over the SDF rect, runs a jump flood over an `rg16i` target, and stores the distance into an `r16_snorm` target. It draws the SDF when the frame before drew an item whose shader sets `uses_sdf` (`renderer_viewport.cpp:397-435`, `:689-690`). With no SDF, the template reads a 4x4 zero texture.

WebGL 2 renders into neither `rg16i` from three's `IntType` nor any `snorm` format.

## Decision

**The translated canvas draws Godot's SDF passes from `canvas_sdf.glsl`, in the frame a shown item reads the SDF, and only when what the SDF holds changes.**

- `CanvasSdf` draws the occluders with Godot's `canvas_occlusion.glsl` in `MODE_SDF`, then the load, flood and store passes of `canvas_sdf.glsl` as compute passes (ADR-0112).
- An open polygon draws its edges as the rectangles Vulkan rasterises a 1 px line as, as the canvas lines do.
- `TemplateSdf` keeps the objects of the items whose shader calls `texture_sdf`. A render with no shown reader draws no SDF, and the items read the zero texture.
- A render draws the SDF only when the view size, the SDF settings, the occluders' shapes or their places change. A still frame reads the SDF drawn last.
- The SDF settings come from the SubViewport's `sdf_oversize` and `sdf_scale`, or from the project's `rendering/2d/sdf/oversize` and `rendering/2d/sdf/scale` for the root.
- A store into a normalised format that WebGL 2 renders into no target of rounds the value to the format's steps (`withNormalizedStores`). The host draws such an image into a float target, which keeps what the format rounds away.

## Departures from Godot

- The flood targets are `RG32I`, not `rg16i`. Reason: three types only `IntType` as `isampler2D`, and GL takes `RG16I` only from shorts. Cost: twice the bytes for two targets. The pixels are the same.
- The SDF that items read is `R16F`, with each value rounded to `r16_snorm` steps by the store. Reason: WebGL 2 renders into no `snorm` target. Cost: none in the e2e scenes, which stay within 1/255.
- The SDF draws in the frame of its readers, not after the frame that drew them. Reason: the previewer draws a still frame on demand, so the frame after may never come. Cost: none. Godot's first frame reads the zero texture, which the previewer never shows.
- A still frame draws no SDF. Godot draws it every frame a reader shows. The pixels are the same.
- A TileMapLayer publishes its tile occluders as one caster for each occlusion layer, cull mode and closure, in the layer's frame. Godot makes one occluder for each polygon of each cell (`tile_map_layer.cpp:666-684`). Reason: a large layer then adds a few casters to walk each frame, not thousands. Cost: none. The pixels are the same.
- Every occluder draws, with no cull against the SDF rect. A draw outside the rect writes nothing.

## Consequences

- The `2D SDF` step of the frame profile counts the draws. A still frame of `unit-canvas-sdf.tscn` runs it 0 times, and a pan once a frame.
- GPUParticles2D does not collide with the SDF. #1163 owns it.
