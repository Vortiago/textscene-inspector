# A sub-emitter takes its parent's emissions by index

- Status: Accepted.
- Related: ADR-0098 (a particles shader steps as one point pass drawn once per texel).

## Context

Godot's particles template appends each `emit_subparticle` call to the sub-emitter's buffer with `atomicAdd`, and the sub-emitter's particle takes an emission with another `atomicAdd` (`particles.glsl`, `particles_storage.cpp:1130-1151`). WebGL 2 has no atomics and no storage buffer. A sub-emitter's settle consumes only the emissions of its parent's last step: its first step clears the buffer and runs in `sub_emitter_mode`.

## Decision

**The previewer draws two lowered variants of `particles.glsl`. The step appends nothing, and answers each call from a per-particle limit. A capture pass reads each emission of the parent's last step, and the sub-emitter's particle `k` takes the emission at `count - 1 - k`.**

- A **Lowered template** replaces exact spans of Godot's text, so a change in Godot's text fails the build loudly (`shaders/template/loweredTemplates.ts`).
- The capture pass runs the step again and keeps the call that `params.emission_wanted` names. One round reads each particle's next call, until a round reads none or the sub-emitter's `amount` is full.
- The order `count - 1 - k` is the order lavapipe's atomics run in, so a pose matches `pnpm ref:godot`. Godot's own order varies between runs on a threaded driver.
- A limit counts the calls of each particle that `atomicAdd` lets in under `particle_max`, in the capture's order. A shader that reads no answer of `emit_subparticle` steps with no limit, so only a shader that reads one pays a capture at each step.
- The parents of one scene publish their emissions through `SceneSubEmitters`. Each parent's step zeroes the sub-emitter's buffer (`particles_storage.cpp:1135-1140`), and Godot steps systems in tree order. So the sub-emitter takes the parent nearest before it in tree order, or the last parent when none comes before it.

## Consequences

- A parent settles before its sub-emitter, so the sub-emitter's pose waits one settle.
- An emitter with no `sub_emitter` compiles no capture pass.
