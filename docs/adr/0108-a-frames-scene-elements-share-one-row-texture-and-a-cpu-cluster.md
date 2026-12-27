# A frame's scene elements share one row texture and a CPU cluster

- Status: Accepted.
- Related: ADR-0054 (a lightmap is read from the real bake), ADR-0088 (a specialisation constant folds into its own program), ADR-0093 (a program's storage buffers share one row texture).

## Context

Godot's scene shader reads the lights, reflection probes, decals, lightmaps and lightmap captures of a render from storage buffers that every draw shares (`scene_forward_clustered_inc.glsl:193-250`). A fragment finds the elements that touch it through `cluster_buffer`. Godot fills that buffer on the GPU: `cluster_render.glsl` rasterises each element's box and marks the tiles with `atomicOr`, and `cluster_store.glsl` packs the marks (`cluster_builder_rd.cpp:470-620`).

WebGL 2 has no storage buffer, no compute shader and no atomic. ADR-0093 gives each program one row texture for its storage buffers. A row texture per program would upload the same element words once for each program that a frame draws.

## Decision

**The buffers of a render's elements are one `RGBA32UI` texture, `FrameRows`, that every spatial program of the frame reads. The CPU builds `cluster_buffer` for the WebGL backend.**

- `FORWARD_BUFFERS_APART` lists `cluster_buffer`, `omni_lights`, `spot_lights`, `area_lights`, `reflections`, `decals`, `lightmaps` and `lightmap_captures`. A program reads them through one sampler. Its own buffers stay in its own row texture.
- The frame writes the rows again only when the view, the size, the layout or an element source changes.
- `buildCluster` marks each element in the tiles that the shape Godot rasterises reaches: a sphere for an omni light and a wide spot, a cone for a narrow spot, and a box for a decal and a probe (`cluster_builder_rd.h:245-376`). A box and a cone reach a tile when their screen outline meets it, and a sphere when it meets the tile's view-space column. Each marked tile takes every depth slice from the shape's nearest to its farthest corner. That is a superset of the tiles and slices Godot's raster marks. A fragment still runs Godot's inside test, so the picture is the same.
- An omni light, and a spot light wider than 60 degrees, is the box around its sphere. A narrower spot light is the box around its cone, as `cluster_builder_rd.h` sizes it. The lights are sorted nearest to the camera first, so an element's index is its row.
- Each render packs the current omni, spot and area light rows in nearest-first order. For each new list, the frame compares each volume with the previous volume at that index. Type, shape, transform and half extents determine coverage. This catches changes in node scale even when the light row is identical. Energy, colour and shadow settings can change a row without changing coverage.
- The cluster is rebuilt when the viewport, camera, light coverage, probes or decals change. A new cluster with the same dimensions clears and reuses its word array. Per-instance pairing reads world bounds prepared from the same render's light list, with the current instance layers and box.
- A light projector is a rectangle of the decal atlas, as in Godot. An omni light's projector is held as a panorama, which the CPU atlas build copies as two paraboloids (`copy_to_fb.glsl:130-158`).
- The full cluster stores the words that `cluster_store.glsl` writes. A WebGPU backend can run Godot's raster and store passes into this layout.
- Forward+ can pack a cluster if the scene has no area lights. The limit is 32 each for omni lights, spot lights, decals and probes. Count hidden elements too. Check the actual rows before packing. A reader that needs full lists or lacks these bounds uses the full cluster.
- Fog density and colour read the same cluster. The density program reads masks when `max_cluster_element_count_div_32` is zero and full lists otherwise. Changing a camera's environment cannot change the layout.
- A standalone `beforeEachDraw` callback can supply the scene after three chooses the first program. Without a hook at key time, colour also reads the layout from the uniform. The previewer knows the scene at key time and folds that choice out of both stages.
- One texel at `tile * 32 + slice` holds four masks in omni, spot, decal and probe order. For each type the CPU clips the tile mask to the slice's first and last rows. A row between them can touch the tile in another slice. Keep that bit so the shader visits the same rows in the same order as Godot.
- The program key and the row writer use the same layout for a draw. A camera or a light can move without a program change. Adding the 33rd row of any type selects full lists before the next draw. Removing it allows packed masks again.
- `decal_atlas` is a second upload of the `decal_atlas_srgb` bytes, because WebGL 2 has no texture views.
- A draw binds one lightmap and one shadowmask array of the eight `lightmap_textures` slots, because GLSL ES 3.00 indexes a sampler array only by a constant.
- `ss_effects_flags` comes from the render's SSAO and SSR. The previewer resolves SSR before the colour pass, so `RESOLVE_SSR` is never set.
- A dynamic GeometryInstance3D takes its capture from the LightmapGI probes as Godot's `_update_dirty_instances` does. The CPU walks the BSP, blends towards the target at `probe_capture_update_speed`, and stops at a float32 fixed point.

## Consequences

- Frame writes compare words against the last texture contents, including the zeros left by a shorter input. Pending changes to a single row share one texel range. An edit across one row boundary splits there. A small change to two adjacent tiles can then leave the rest of the cluster on the GPU. Each write adds at most two ranges. At the draw, the row node can upload those ranges to a known sampler if this context holds the preceding version. The shared texture never carries partial upload ranges. New layouts, changes across three or more rows and contexts missing the preceding version use a full upload.
- The lit colour pass leaves a material 11 of the 16 fragment samplers. It leaves 3 in a render with every screen-space effect and the volumetric fog, for a draw paired with a projector and a soft shadow. `litFit.test.ts` counts them.
- The CPU cluster marks about 18% more probe tiles than Godot's raster in a view of 8 probes over a floor. Each extra tile costs one inside test per fragment.
- On lavapipe, 8 box-projected probes add 10.5 ms to a frame against 6.1 ms in Godot, and 40 decals add 3.0 ms against 1.6 ms. The same scene without them is 2.6 times Godot's cost.
- A decal atlas change uploads the atlas twice.
- One three.js texture keeps one sampler, so a light projector reads its own view of the decal atlas with `rendering/textures/light_projectors/filter`. The view takes a fragment unit, so a draw paired with a projector and a soft shadow leaves a material 9 of 16. A projector filter that differs from the decal filter uploads the atlas once more.
