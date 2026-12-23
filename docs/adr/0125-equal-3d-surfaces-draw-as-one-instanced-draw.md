# Equal 3D surfaces draw as one instanced draw

- Status: Accepted.
- Related: ADR-0105 (canvas batches), ADR-0124 (occlusion culling).

## Context

Godot's Forward+ renderer sorts each render list by its keys. `_fill_instance_data` then draws each run of equal consecutive elements as one draw with an instance count (`render_forward_clustered.cpp:866-896`). Equal means the same material, shader, mesh, surface, depth layer, lightmap, projector and soft-shadow flags, LOD and mirror. A MultiMesh and an instance with its own buffers, such as a skinned mesh, never repeat.

Each element keeps its own record in the `instances` buffer, which the shader reads at `draw_call.instance_index + INSTANCE_INDEX`. The colour, alpha and shadow lists repeat (`:2799-2802`). So does the depth prepass, which draws the opaque list.

Without repeats, the previewer draws once for each surface of each instance, and each draw costs CPU time.

## Decision

**The previewer draws each run of equal surfaces as one instanced draw of an `InstancedBufferGeometry` that shares the source's buffers. The instances block holds each member's record in draw order.**

- The key and the rule are Godot's (`godot/rendering/surfaceRepeats.ts`). The opaque sort orders by them after the material, so equal surfaces sit together, as in Godot.
- three's render list merges after its sort: a run's first item takes the run's geometry, and the other members leave the list. A draw that its hooks would skip leaves the list too.
- Only Forward+ repeats. Mobile draws each element alone, as Godot's Mobile renderer does (`render_forward_mobile.cpp:2555`), and so does Compatibility. A skinned, blend-shape or MultiMesh surface never repeats (`:866`).
- The depth prepass sorts its surfaces in the opaque list's order before it merges, as Godot's prepass draws that list. Two surfaces with different depth functions can overlap, so their order can change a pixel.
- Shadow casters draw one at a time, as three's shadow pass draws them. A run's shadow draw would cost more CPU than three's single draws of its members, so the shadow lists do not repeat yet (#2637).
- The `instances` block holds 93 records, the most that fit in the 16,384 bytes WebGL2 guarantees for a uniform block (176 bytes a record). A run starts a new draw past 93 members, where Godot's `MAX_REPEATS` is about a million. A storage buffer, as Godot has, needs WebGPU (#1788).
- A block of one record is smaller than the program's block. Such a block takes a range of a page, and a draw binds the whole block from the range's offset. Each page is a buffer of 64 KiB that never grows, and keeps a whole block past its last range. A context adds a page when the others are full. A page does not grow through a copy, as the driver of an Adreno 840 loses a copy from a buffer that a draw of the same frame reads. The surfaces of that buffer then disappear with no error.
- The frame profile counts each member as an object, as Godot's monitor counts each element (`:816`).

## Consequences

- Repeats change no pixel. The draw counts fall towards Godot's, and so does the CPU time of a frame with many equal surfaces.
- Two departures change the draw count only. A run past 93 members draws again. Between equal keys the previewer orders by distance, where Godot's order is not fixed. So a mix of mirrored and unmirrored instances can draw a different number of times.
- Shadow casters draw once each where Godot repeats them.
- `sorting_offset` does not move a draw's depth layer, as the previewer reads it nowhere yet (#2634).
