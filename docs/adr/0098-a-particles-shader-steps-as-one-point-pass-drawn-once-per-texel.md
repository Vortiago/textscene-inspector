# A particles shader steps as one point pass drawn once per texel

- Status: Accepted.
- Related: ADR-0076 (Godot's shaders run through one transpiler), ADR-0093 (a program's storage buffers share one row texture).

## Context

Godot steps the particles of a GPUParticles3D with its particles template, `particles.glsl`, a compute shader. Each invocation reads and writes its own element of the `particles.data` buffer (`particles.glsl:255`). WebGL 2 has no compute shader and no storage buffer. A fragment writes one texel of its own target, and the `ParticleData` element of one particle fills 7 texels of four words.

## Decision

**A step draws one point pass into a row texture once for each texel of a particle's element. A uniform, `compute_texel`, names the texel that the draw keeps.**

- The pass holds the element in a local from the first read in `main`, so the shader reads and writes the particle as Godot does. At the end it keeps the words of the named texel at that texel's place in the row texture.
- One program serves every draw of a step, as one compute shader serves Godot's dispatch. A program for each texel compiled 7 programs for each shader, and the load of the shader golden took 7.4 s on lavapipe, not 1.8 s.
- The settle builds every program of a step before the first step, and waits for the driver to link them on its own threads (`KHR_parallel_shader_compile`), as Godot compiles on its worker pool (`shader_rd.cpp:555`). A driver without the extension links at the first draw. Emitters of one shader text share one transpile, and a parameter edit keeps it.
- The particles live in two row textures in turn. A step copies the current texture into the next, then draws over the copy, so a particle the shader does not touch keeps its words.
- A write into two elements, or an element index that changes after the first read, is refused with a message.
- The pass sets `params.sub_emitter_mode` and `params.can_emit` as Godot does (`particles_storage.cpp:1130`, `:1154`). ADR-0107 says how a sub-emitter takes the emissions.

## Consequences

- The whole process runs once for each texel of a step: 7 runs of `start()` or `process()` for each particle, where Godot runs one.
- The previewer settles the pose on load and draws it as instances. While `TIME` holds, a frame runs no step. While it moves, each frame runs the steps Godot's frame loop runs (ADR-0083).
- The settle runs its steps in an 8 ms share of each frame, which every emitter's settle shares, and reads the particles back without a stall. A load or reload holds the main thread for at most one step at a time.
