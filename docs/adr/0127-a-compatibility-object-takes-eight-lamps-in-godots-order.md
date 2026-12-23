# A gl_compatibility object takes eight lamps in Godot's order

- Status: Accepted.
- Related: ADR-0088 (a specialisation constant folds into its own program), ADR-0096 (a gl_compatibility project sums its light passes in one draw), ADR-0108 (Forward+ finds a fragment's lights through the cluster).

## Context

GLES3 has no light cluster. A lamp here is an omni or a spot light. Each object lists the lamps that light it, at most 8 of each type (`renderer_scene_cull.cpp:2959-3036`). When more reach it, Godot scores each lamp by its distance over its range times its energy, and keeps the 8 lowest scores.

Equal scores are common: a row of equal lamps over one floor gives them. Godot then keeps the lamps it paired first, and it also stops at the first 32 that reach the object. Both depend on the order of the pairs, which comes from Godot's instance list and its bounding volume tree (`dynamic_bvh.cpp`).

GLES3 folds `DISABLE_LIGHT_OMNI` and `DISABLE_LIGHT_SPOT` per object (`rasterizer_scene_gles3.cpp:3407-3413`). In three.js, a changed fold emits a material's stages again, and the objects of one material share its program.

## Decision

**Each draw lists the lamps of its object, in the order Godot pairs them, and a program holds the types of lamp of the whole scene.**

- One block of 32 rows for each type of lamp holds the lamps of a render. Every draw of the render reads the same block. A draw uploads only its count and its 8 indices.
- An object pairs by the box of its whole instance, as the scene cull holds it. So every surface of a mesh, and every copy in a MultiMesh, takes the same lamps.
- A skinned surface pairs by the box of its own pose, which the cull's box does not follow. `custom_aabb` replaces that box and `extra_cull_margin` grows it, as in Godot. Godot pairs by the posed box of the whole mesh, so a mesh of several surfaces can take other lamps when more than 8 reach it.
- Each box of an object or a lamp holds 32-bit floats at every step, as Godot stores it. Lamps at one distance often differ in the last bit alone, and that bit picks the 8.
- `DynamicBvh` ports Godot's tree insertion. It gives each lamp a rank, once for each render that holds more than 8 lamps. An object first takes the lamps after it in the scene, by rank, and then the lamps before it, last in the scene first.
- A program leaves out a type of lamp only when the scene holds none of it, hidden ones included. So a lamp that flickers, or an object that leaves its range, compiles nothing.

## Consequences

- An object that no lamp reaches still runs the light loop of a scene with lamps, zero times.
- The tree holds lamps only. In Godot, reflection probes, decals and fog volumes take places in it too, so a scene with those can break a tie differently.
- A lamp that moves gets its rank from a fresh tree. Godot keeps the tree and moves the leaf, so a moving lamp can break a tie differently.
- A sun takes no place in the tree, because its box has no size (`renderer_scene_cull.cpp:1679`). So the preview sun changes no pair.
- The fullest program reads 12 uniform blocks in the fragment stage, which is the least a WebGL 2 device offers. A new block needs a free place first.
