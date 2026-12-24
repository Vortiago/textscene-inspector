# The alpha pass sorts by Godot's key, filled before three's sort

- Status: Accepted.
- Related: ADR-0125 (equal 3D surfaces draw as one instanced draw).

## Context

Godot sorts the alpha list by the material's `render_priority`, then by the depth of the geometry instance, far first (`render_forward_clustered.h:713-717`). The depth is the distance from the camera to the centre of the instance's box, or to the node's origin when `sorting_use_aabb_center` is off, less `sorting_offset` (`render_forward_clustered.cpp:941-956`). An orthogonal camera measures from its near plane. Every draw of an instance shares that depth: each surface, each `next_pass` link and the overlay of each surface.

Godot lists the draws of each instance in turn (`render_forward_clustered.cpp:942`). It adds each draw at the head of its instance's list (`render_forward_clustered.cpp:4147-4148`), in the order surface, its links, the overlay, the overlay's links, for each surface in turn. Its insertion sort keeps that list order for a tie. So at one priority and depth, the draws of one instance stay together, the later surface draws first, and in one surface the later pass draws first.

three sorts its transparent list by group order, render order, then the depth of each object's own position. A material is shared by many objects, so a material cannot hold a draw's place.

## Decision

**Before three sorts a render list, each alpha draw gets Godot's key, and three's transparent sort compares those keys.**

- The render list's sort, which already notes the camera for repeats (ADR-0125), fills each key once a render: the priority, the depth and the draw's place. The comparison then computes nothing.
- Depth sorting and light pairing read the same instance box through the draw hooks. The scene cull uses the current pose of each surface the preview skins and the rest box of every other surface. It includes surfaces outside the camera. A `custom_aabb` replaces the combined box before `extra_cull_margin` expands it. A surface's extra passes reuse the result. When the instance has no box yet, a skinned draw uses its own pose. A rigid draw falls back to its geometry. Sorting by origin uses the node transform.
- A draw's place is its surface index and its pass, kept per drawn object. The base draw, each link and each overlay set their own when they mount. Each primitive of an imported glTF mesh is a surface of the mesh's instance, in primitive order. Each draw pass of a GPUParticles3D adds its surfaces after those of the draw pass before it. The points of a surface draw through a child at the place of their surface.
- Every draw of an instance carries the instance's draw hooks, so the hooks name its instance. At a tie of depth, the instances keep the order in which the render's list first meets them, so one view draws alike whatever an earlier view held.
- The overlay draws once for each surface, as Godot adds it once for each.
- The priority is the render order plus the material's `render_priority`. A Sprite3D and a Label3D set their `render_priority` as the render order. The opaque sort adds the two the same way.
- Three's group order stays first. A 2D canvas draw has no place, so its groups keep three's order. The gizmos and the navmesh overlay draw in the gizmo group, so they draw after every scene draw.

## Consequences

- Godot poses skinned triangles, lines and points. The preview does this for an ArrayMesh in a scene. For an imported GLB, three's loader binds the skeleton only to triangles. Skinned GLB lines and points therefore contribute their rest boxes in the preview, which can change the sort order and the lights that reach a mesh.
- An alpha draw costs one depth a render.
- Godot orders the instances of a tie by its cull. The previewer orders them by the render lists, so two instances at one depth can draw in the other order.
- Past 16 draws Godot's sort is an introsort, which does not keep the list order of a tie (`sort_array.h:298-302`). The previewer keeps the order of the short list for every length, so a long list of equal keys can draw in another order than Godot.
- three sorts its transmissive list with the same order, so a transmissive draw gets a key too.
