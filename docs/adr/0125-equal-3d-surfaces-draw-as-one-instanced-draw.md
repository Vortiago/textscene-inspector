# Equal 3D surfaces draw as one instanced draw

- Status: Accepted.
- Related: ADR-0105 (canvas batches), ADR-0124 (occlusion culling).

## Context

Godot's Forward+ renderer sorts each render list by its keys, and `_fill_instance_data` draws each run of equal consecutive elements as one draw with an instance count (`render_forward_clustered.cpp:866-896`). Equal means the same material, shader, mesh, surface, depth layer, lightmap, projector and soft-shadow flags, LOD and mirror. A MultiMesh and an instance with its own buffers, such as a skinned mesh, never repeat. Each element keeps its own record in the `instances` buffer, which the shader reads at `draw_call.instance_index + INSTANCE_INDEX`. The colour and alpha lists repeat, and so do the depth prepass, which draws the opaque list, and the shadow lists (`:2799-2802`). Godot's occlusion demo draws 135 times a frame. The previewer drew 11,225 times, one draw for each surface of each instance, and each draw costs CPU time.

## Decision

**The previewer draws each run of equal surfaces as one instanced draw of an `InstancedBufferGeometry` that shares the source's buffers. The instances block holds each member's record in draw order.**

- The key and the rule are Godot's (`godot/rendering/surfaceRepeats.ts`). The opaque sort orders by them after the material, so equal surfaces sit together, as in Godot.
- three's render list merges after its sort: a run's first item takes the run's geometry, and the other members leave the list. A draw that its hooks would skip leaves the list too.
- The depth prepass sorts its surfaces by material and key before it merges. A depth-only draw's order changes no pixel.
- three's shadow pass calls one hook a caster. The first hook of a shadow view walks the scene as three's pass tests its casters, merges the runs, and draws each run through its first member's hook. The other members' hooks then skip. A caster with no partner keeps three's draw. A run draws the surface's own depth variant, which reads each member's record, where a single caster draws Godot's shared default depth.
- The `instances` block holds 93 records, the most that fit in the 16,384 bytes WebGL2 guarantees for a uniform block (176 bytes a record). A run starts a new draw past 93 members, where Godot's `MAX_REPEATS` is about a million. A storage buffer, as Godot has, needs WebGPU (#1788).
- A block of one record is smaller than the program's block. Such words take a range of one buffer for each context, and a draw binds the whole block from the range's offset. The buffer keeps a whole block past its last range.
- The frame profile counts each member as an object, as Godot's monitor counts each element (`:816`).

## Consequences

- No pixel changes. Every value-check scene is byte-identical before and after, and so is the occlusion demo cut.
- The draws fall to Godot's counts in most scenes. The occlusion demo cut draws 216 times where it drew 309, and its CPU time falls from 58 ms to 33 ms a frame.
- Departures in draw count only: a run past 93 members draws again. Between equal keys the previewer orders by distance, where Godot's order is not fixed, so a mix of mirrored and unmirrored instances can draw a different number of times: 18 draws for Godot's 21 in a scene of 22 boxes.
- Each shadow view walks the scene once more, which costs CPU time where three's pass walks it anyway.
- `sorting_offset` does not move a draw's depth layer, as the previewer reads it nowhere yet.
