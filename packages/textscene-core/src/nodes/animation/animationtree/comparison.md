---
type: AnimationTree
category: 3D
status: limitation
fixture: unit-animationtree-blend.tscn
image: unit-animationtree-blend
renders_as: no geometry of its own, a working blend-tree driver
---

# AnimationTree

AnimationTree drives another node's clips through a blend tree and draws no geometry of its own. The previewer evaluates the tree while playing, so two clips from its `AnimationPlayer` are mixed and applied at once (ADR-0019). Each clip plays once, wraps or runs there and back, as its `loop_mode` says. While `active` is false, the tree holds its pose, and it plays from the start once it is active. The stills show the rest pose only.

`root_motion_track` holds the node or the bone it names in place while the tree plays, as in Godot. The tree reads its own property, not the one of its `AnimationPlayer`.

A tree that reaches a clip its `AnimationPlayer` lacks, or an input with nothing connected to it, moves nothing. The Animation panel then says what stops it. A clip at weight 0 counts as reached. The states that a `StateMachine` is not in do not count, nor do the inputs that an `AnimationNodeTransition` with `sync` off does not play. A Transition whose saved index names no input plays nothing, unless its file has an `input_count`. That count makes such an index the first input.

## Linting

<!-- lint:begin AnimationTree -->
Strict parsing format-checks these `AnimationTree` properties, plus 13 inherited from AnimationMixer, 10 inherited from Node. A malformed value is always an **error**; a value that is merely outside a bound is an error only where Godot's setter refuses it, and a **warning** where only the property's inspector hint states the bound (ADR-0032).

| Property | Accepts | Out of range |
| --- | --- | --- |
| `advance_expression_base_node` | NodePath("path/to/node") |  |
| `anim_player` | NodePath("path/to/node") |  |
| `parameters/*` | any Variant — the type comes from the live AnimationNode graph, not the .tscn |  |
| `process_callback` | enum 0-2 (PHYSICS/IDLE/MANUAL) | warning |
| `tree_root` | null, SubResource("id"), ExtResource("id") or Resource("path") |  |

| Rule | Reports | Severity |
| --- | --- | --- |
| `binary-resource-reference` (all nodes) | `binary-resource-reference` | info |
| `valid-animationtree-properties` | `animationtree-missing-tree-root` | warning |
|  | `animationtree-anim-player-not-found` | warning |
|  | `animationtree-anim-player-wrong-type` | info |
|  | `animationtree-inactive` | info |
<!-- lint:end -->

`active`, `deterministic` and `reset_on_save` fall back to `true` on an unparseable bool, and `root_motion_local` to `false`. The enums re-check membership through `enumOr` and fall back to `IDLE` (1), `DEFERRED` (0) and `FORCE_CONTINUOUS` (2). `audio_max_polyphony` falls back to `32` on a parse failure, but an out-of-range integer passes through unwarned. `tree_root` has no fallback: absent, it stays unset.

## Known limitations

- **Approximated** Blend weights are per clip, not per bone, so a filtered `AnimationNodeBlend2` moves the whole skeleton.
- **Approximated** An `AnimationNodeAnimation` plays its clip forward at the length and the `loop_mode` of the clip, whatever its `play_mode` and its custom timeline.
- **Approximated** An `AnimationNodeAdd2`, an `AnimationNodeAdd3` or an `AnimationNodeSub2` below 0 draws the weighted average of its inputs, where Godot adds them while `deterministic` is on.
- **Approximated** An `AnimationNodeBlend2` or an `AnimationNodeBlend3` outside its range draws at most the pose of one input, where Godot goes past that pose.
- **Approximated** A track whose clips weigh less than 1 in total blends toward its authored value, which Godot leaves out of the blend.
- **Approximated** A weight below 0 of a clip at one time scale, as in an `AnimationNodeSub2`, is left out, where Godot subtracts it.
- **Approximated** A clip that the tree reaches at two time scales plays at the one with the most weight.
- **Resource gap** A clip from a library in a file does not play, and the other clips of the blend play without it.
- **Needs runtime** An `AnimationNodeTransition` stays on its saved input, with no auto-advance and no cross-fade.
- **Needs runtime** A `StateMachine` root evaluates its saved `current_state` or its start state, with no travel or transition timing.
