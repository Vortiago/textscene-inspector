# A Godot compute file runs on CPU workers unless WebGL2 draws it whole

- Status: Accepted.
- Related: ADR-0072 (the shader module stays free of the renderer), ADR-0075 (any Godot project), ADR-0076 (TSL output), ADR-0103 (texel passes), ADR-0111 (group tiles).

## Context

A Godot project can hold its own compute files, which its scripts bind and dispatch through `RenderingDevice`. WebGL2 has no compute stage. The renderer already lowers some of Godot's own compute templates to fragment passes (ADR-0103, ADR-0111), but a fragment pass cannot run every compute program: buffers, push constants, integer images and atomics whose returned values a program reads have no draw form. A person who edits a compute file wants to see what Godot gives for it, at any speed.

## Decision

**The shader module compiles a compute file under Godot's file rules, and runs each dispatch on an evaluator of the typed tree on the CPU, in workers. WebGL2 draws a dispatch only where the plan shows that the draws run the whole program.**

- `compileCompute` reads the file as `RDShaderFile::parse_versions_from_text` does, then compiles the compute stage with the template front end that reads Godot's own templates. Refusals carry Godot's or glslang's message and the place in the file.
- The CPU evaluator runs each workgroup's invocations in turn, and stops at each barrier until every invocation reaches it. It follows Godot's device where Vulkan leaves a result open: Godot's answers come from llvmpipe.
- `ComputeRunner` splits a dispatch over workers by workgroup, unless an atomic can order the workgroups. A worker that fails to start or load rejects the dispatch: a runner given a worker factory never runs in the calling thread, where a runaway loop blocks the page and the abort signal cannot fire. A runner made without a factory runs in the calling thread.
- `Webgl2Compute` takes a program only on positive evidence from its resources, calls and loops. A draw has no step limit or abort, so it takes only loops that end by their form: a `for` whose counter starts at a constant, steps by a constant towards a constant bound, and is not written in the body. The trips of nested loops and of the calls inside them multiply, and a program past 65,536 trips per invocation runs on the CPU. A failed link or run falls back to the CPU, and the result's reason says why.
- A result holds new bytes. No GPU handle outlives a dispatch, so the caller owns every result and uploads it where it draws it.
- `ComputeSession` holds a file under edit: a newer revision stops the one before, and a late result never becomes the latest. A resource at a slot the newest program declares persists from one revision to the next, as a `RenderingDevice` keeps its buffers. A resource at no such slot is dropped, so the buffers of earlier edits do not pile up.
- The package runs no project script. The caller gives each binding and dispatch.

## Consequences

- Any compute file Godot accepts compiles, and each dispatch gives Godot's bytes within the device tolerance. The template inventory (`guide/compute-templates.md`) shows where it does not, with the cause.
- The CPU path is slow: 131,072 invocations of the issue's workload take about 70 ms on four workers. A preview can still show the result.
- A program that reads, in one dispatch and without a barrier, what other invocations write has no defined order. Its answer can differ from Godot's.
- A multisample texture binds with a `samples` count, and its bytes hold each texel's samples one after the other. WebGL2 cannot read one, so the CPU runs its program. Godot cannot upload data to one, so the recorder fills it with a draw that shades each sample from the bytes.
