# Pixel snap moves what an item draws, not the item

- Status: Accepted.
- Related: ADR-0036 (canvas order), ADR-0060 (live scene passes).

## Context

Each Godot viewport holds two flags. With `snap_2d_transforms_to_pixel`, the canvas cull rounds the origin of each canvas item, parent first (`renderer_canvas_cull.cpp:360-365`). With `snap_2d_vertices_to_pixel`, the canvas shader rounds each vertex to a pixel of the target (`canvas.glsl:289`). The root viewport takes both from the project (`scene_tree.cpp:2106-2110`), and a SubViewport holds its own.

The node keeps its fraction. A Light2D, a LightOccluder2D and a Camera2D read `get_global_transform`, which no viewport rounds. So one node has two transforms: the one its children and its lights read, and the one its pixels draw with.

In the previewer a node is a three.js group. Its lights, its occluders and its children sit below that group, beside the meshes it draws. Most canvas items draw through Godot's translated canvas template. Controls and text draw through a three.js material.

## Decision

**A group keeps the node's own transform. A `CanvasItemPixels` object below it holds the meshes, and only that object rounds.**

- `CanvasItemPixels` walks from the target of its canvas down to the item and rounds as the cull does. It does so only where the viewport snaps. It hands three.js a finished world matrix, so a clip rect that hangs below it follows.
- A y-sorted group rounds its items before it sorts them, and does not round the group again for each item, as Godot's sort does.
- The view of the canvas rounds in the render, not in the Camera2D. A Parallax2D reads the camera before that rounding.
- The canvas template reads its own `use_pixel_snap` flag. A three.js material gets the same rounding as one program injection. Both read the transform of the target the frame draws into, and both move the UV by the shader's `1e-5` (`canvas.glsl:293`).
- A vertex that Godot does not draw must not round. So a StyleBox texture, a nine-patch and a radial fill draw Godot's triangles where the vertices snap, and a text run draws one quad for each glyph. Equal glyphs share one cell of the raster, as in Godot's font texture. A run whose cells pass 2048 px on a side stays one quad.

## Consequences

- With both flags off, no matrix is walked and no program changes.
- A Control below skipped Node2Ds has one group for the whole chain. Its `userData` lists the items, and the walk rounds each.
- A drawing outside `CanvasItemPixels` does not snap. A new canvas painter goes inside it.
- A group that places an item says so in its `userData`. The type of `<Node2DGroup>` requires it.
- The gizmos and the selection outlines follow the node, so they sit off the drawn item, by up to half a pixel for each item of its chain.
