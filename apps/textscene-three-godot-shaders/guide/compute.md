# Compute shaders

`@textscene/three-godot-shaders` compiles and runs a Godot 4.6.3 compute file in a browser: a `.glsl` file with a `#[compute]` section, as `RDShaderFile` reads it. The package runs each dispatch on the CPU in workers, or as WebGL2 draws where the draws run the whole program. Each run gives the bytes Godot's `RenderingDevice` gives for the same file, bindings and workgroup counts. [compute-templates.md](compute-templates.md) holds the same check for each compute template of Godot's renderers.

The package runs no project script. A Godot project binds its buffers and dispatches from GDScript or C#, so the caller gives each binding and each dispatch.

## Compile

`compileCompute({ path, text, readInclude, version })` reads the file under Godot's file rules (`rendering_device_binds.cpp:40`):

- `#[versions]` entries, with `#VERSION_DEFINES` replaced by the entry that `version` names;
- `#include` paths relative to the including file, and Godot's built-in includes;
- the `#[compute]` stage, with its preprocessor, its layout and its resources.

The answer holds a `program` or a `refusal`. A refusal is a `ComputeDiagnostic`: its kind, Godot's or glslang's message, its place in the file, and its line in the stage text, as glslang counts it. A stage of more than 4 MiB of text, or whose macros place more than 1,048,576 tokens, is refused before it compiles. A compile that takes more than 1,048,576 steps, about 19 times the largest of Godot's own compute templates, is refused with the kind `unsupported`. Each line costs 16 steps before it is split, so a file of more than 65,536 lines is refused before its lines are built. An expression or a statement that nests deeper than 256 levels is refused too, because each pass over its tree recurses once a level. So is an array of more than 8 dimensions. A function that reaches itself through its calls is refused as glslang refuses it, with `Recursion detected`. Text or include text that is not a string is refused with the kind `unsupported`. `compileComputeStage({ path, text })` compiles a raw stage, as `RDShaderSource.source_compute` takes it.

A program lists what it needs:

- `resources`: each set and binding, its kind (storage buffer, uniform buffer, image, sampled texture, texture or sampler), its format, its access and its array size;
- `pushConstant`: the size of the push constant block, padded to 16 bytes as Godot reflects it (`rendering_shader_container.cpp:587`);
- `specializationConstants` and `workgroupSize`.

A program is reusable. Inputs that change from one dispatch to the next go in the dispatch.

## Dispatch

```ts
const runner = new ComputeRunner({
  createWorker: startComputeWorker,
  gpu: new Webgl2Compute(renderer),
});
const result = await runner.dispatch(program, {
  groups: [16, 1, 1],
  bindings: [{ set: 0, binding: 0, buffer: new ArrayBuffer(512) }],
  pushConstant: new Float32Array([time, 0, 0, 0]).buffer,
});
```

A binding holds a `buffer`, an `image` (width, height, depth, Godot's `DataFormat` name and its bytes), `images` for an array of images, or a `sampler`. `depth` holds the layers of a layered image: a cube's 6 faces, a cube array's faces of each cube in turn, or a 1D array's rows. As Godot does, the runner reads a 1D image as one row and an image of no layers as one layer, whatever `height` and `depth` say. A dispatch throws `ComputeDispatchError` with Godot's message, and runs nothing, as Godot's debug build does (`rendering_device.cpp:5509`), when it:

- is not an object, or gives bindings that are not an array of objects;
- gives other than 3 group counts, a group count outside 1 to 65,535, or a workgroup size no Vulkan device must run;
- gives a step limit that is not a finite number above 0, or above 4,294,967,296;
- declares more than 16,384 images, textures and sampled textures in all, counting each array element;
- binds more than 268,435,456 bytes in all, counting a buffer or image bound at two bindings twice, and a buffer and image in one binding both, because each gets its own copy;
- misses a binding, or binds a buffer too small or a resource of another kind. A buffer is too small for the layout its block has with the dispatch's specialisation constants. Godot checks only the default layout and reads zero past the buffer, but the CPU path would build that zero in memory;
- binds an image of a size under 1, or of a sample count Godot has no format for;
- binds an image whose bytes are not exactly its texels, or that is not a square cube of whole sets of 6 faces;
- binds an `imageBuffer`, which Godot 4.6.3 cannot bind (`rendering_device_driver_vulkan.cpp:4351`);
- gives a push constant of the wrong size;
- gives a specialisation constant a value of another type. A whole number passes for a `float`, because a JavaScript number does not say whether it is an integer type.

A read that builds a whole value of more than 1,048,576 lanes, each array counted as 4, stops the dispatch with an error before it builds the value, as an invocation's private values hold no more.

A message names a value the caller gave by its kind and length, such as `Uint8Array of 12 elements`, and shows a string only up to 64 characters.

The result holds:

- `bindings`: what the dispatch wrote, as new `ArrayBuffer`s. The caller's bytes stay as they were.
- `path` and `reason`: where the dispatch ran, and why.
- `statistics`: workgroups, invocations, and steps on the CPU: statements, expression parts, loop passes, calls and the lanes of large copies and comparisons.
- `invalidAccesses` and `firstInvalidAccess`: indexes out of range, which read zero and write nothing.

`runner.dispatch(program, dispatch, { signal })` stops at an aborted signal: its workers end, and the promise rejects with an `AbortError`. `runner.release()` ends every worker.

## Paths

The runner picks a path for each dispatch, on evidence from the program:

- **WebGL2**: on a GPU that draws float colour (`EXT_color_buffer_float`), holds each bound image within its texture size, and filters float textures (`OES_texture_float_linear`) where a sampler reads linear, a program of float 2D images and textures alone, with no buffer, push constant, specialisation constant, array of resources, two resources at one binding, name that starts with `compute_` (the passes' own prefix), atomic whose returned value it reads, or store operand that writes state beside another store. A dispatch of more than one invocation along z runs on the CPU, because a pass draws one fragment per texel. Each loop is a `for` that a constant bounds, within 65,536 trips per invocation, because a draw cannot stop: a `while`, a `do` or another `for` runs on the CPU, where the step limit and the abort signal apply. The runner draws it as fragment passes, split into chunks of at most 16,777,216 invocations. Each chunk spends one step per invocation and one per loop trip from the step limit. Past the limit, the draws stop between chunks and the CPU runs the dispatch. Shared arrays live in tiles that hold every group of a batch at once. A dispatch whose tiles pass the device's texture size or 268,435,456 bytes runs in batches of whole rows of groups, each through the same chunks. Only a dispatch whose single row of groups does not fit, or that writes each layer of an image, runs on the CPU. A pass that stores more than 8 colours, a layer each of a shared array or an image, also runs on the CPU, because ANGLE gives a WebGL2 draw at most 8 draw buffers. If the program does not link or its run fails, the runner runs it on the CPU, and the reason says why.
- **CPU workers**: every other program. The runner splits the workgroups over at most `workers` workers (4 by default, a whole number of at least 1) in batches, unless an atomic on a buffer or an image can order the workgroups. Then one worker runs them all. Each batch copies every binding, so the batches of one dispatch copy at most 67,108,864 binding bytes in all, and a dispatch of larger bindings runs in fewer batches. Each worker keeps its own copy of the program, about 150 bytes a token, so a program of more than 16,384 tokens runs on one worker. A worker keeps at most 8 programs and 65,536 tokens of them, and forgets the oldest past either bound. A worker keeps the compilations of the 8 newest sets of specialisation values of each program, and drops the oldest of all its programs past 32 compilations or 8,388,608 lanes of zero values, 64 MiB.
- **CPU in this thread**: only when the host gives the runner no worker factory, as in Node and tests. A runner given a worker factory never runs in the thread: a worker that fails to start or load rejects the dispatch, because a runaway loop in the thread blocks the page and the abort signal cannot fire.

Ownership is explicit. The WebGL2 path uploads the bound images, draws, and reads the targets back into new bytes. It copies each other bound image too, so a result shares no bytes with the dispatch and no GPU handle reaches the caller. It keeps each program's textures, targets and tiles for its next dispatch: at most 8 programs, and 536,870,912 bytes of images, tiles and tables for all of them. Past either bound it frees the programs it used longest ago. `release()` frees all of them. A consumer that draws a result uploads the bytes itself.

## Godot's device

Godot's answers come from Vulkan over llvmpipe. The CPU path follows that device where Vulkan leaves the result open:

- `min`, `max` and `clamp` with a NaN operand give the other operand (IEEE minNum).
- A NaN stored into a normalised image stores the top of the range.
- Integer division by zero gives 0 for an `int` and all ones for a `uint`. A remainder by zero gives all ones. `%` takes the divisor's sign, as `OpSMod` does.
- A float out of an integer's range saturates to that integer's range, 16 or 32 bits, and NaN converts to 0.
- glslang folds an expression of constants in double precision before the device sees it. The CPU path folds the same expressions with the transpiler's port of glslang's folding.
- A cube read takes the face its direction's major axis picks, X before Y before Z where two axes tie. A linear read or a gather at a face's edge takes texels across it from the next face. At a corner, the missing texel is the mean of the three beside it.
- A workgroup runs its invocations in turn between barriers. A program whose invocations read what other invocations of the same dispatch write, with no barrier, has no defined order. Godot can give another answer.

## A live file

`ComputeSession` keeps a compute file live while a person edits it:

```ts
const session = new ComputeSession(runner);
const outcome = await session.run({ source, dispatches: [first, second] });
```

- A revision runs its dispatches in order. Each dispatch binds only what it replaces, and reads what the dispatch before it wrote.
- The resources at the newest program's slots persist from one revision to the next, as a `RenderingDevice` keeps its buffers. A resource at no such slot is dropped.
- A revision runs at most 4,096 dispatches, and its results hold at most 268,435,456 bytes, a trace counted at 8 bytes a lane and each binding and image object at 512 bytes. A longer or larger revision throws `ComputeDispatchError`.
- A new revision stops the running one. The older revision answers `undefined`, and its late result never becomes `session.latest`.
- A source or include edit compiles again. The same text and includes reuse the compiled program.
- A refused revision answers its `refusal` and leaves `session.latest` as it was.
- `release()` stops the running revision and the runner's workers, and forgets every resource.

The package's browser test edits a source, an include, a buffer and a dispatch size, supersedes a slow revision, and draws each frame's compute image through three.js (`tests/compute/consumer/page/liveScenario.js`).

## Trace

`trace: { group: [x, y, z], lane }` in a dispatch lists the statements one invocation runs, in order, with the value each declaration or expression computes. `lane` is `gl_LocalInvocationIndex`. A traced dispatch runs on the CPU. Only a traced dispatch compiles the recording statements, so a dispatch with no trace does no trace work. A trace holds at most 1,048,576 lanes, each entry counted as 4 beside its value, because a worker copies the whole trace into its reply. A longer trace stops the dispatch with an error.

## Tests

- `pnpm godot:compute` records Godot's answer for each case in `tests/compute/` on llvmpipe.
- `tests/compute/godotCompute.test.mjs` runs each case on the CPU in Node against that answer.
- `pnpm test:shaders:compute` packs the package and runs each case in Chromium, on the workers and with WebGL2 offered, then the live scenarios.
- `tests/compute/templates/` runs each compute template of Godot's renderers and writes [compute-templates.md](compute-templates.md).
- `tests/compute/random/` runs the transpiler's 1,529 random programs (see [testing.md](testing.md)) as compute dispatches, one invocation per input row. 1,492 match Godot. A call class tolerance in `callClassTolerance.mjs` covers 37 of them: it takes each bound from the Vulkan precision table for the built-ins the program calls. Each of the other 37 has its cause in `knownComputeDifferences.mjs`. Record the answers again with `pnpm godot:compute <cases> <answers>`, where both paths are under `apps/textscene-three-godot-shaders/tests/compute/random/`: `randomComputeCases.mjs` and `godot-random-answers.json`.

## Cost

`pnpm perf:compute` times the issue's ordered workload at 128, 8,192 and 131,072 invocations on 1, 2 and 4 workers, the first dispatch of a new runner, and an rgba32f image on both paths. It checks each output against Godot's hash, or the two paths' outputs against each other, before it reports a time. `pnpm perf:compare` compares two runs.

On the cloud container (Chromium, SwiftShader for WebGL2), with medians of 12 samples:

| Workload | Path | Median |
| --- | --- | ---: |
| First dispatch, 128 invocations | 1 worker | 18.0 ms |
| 128 invocations | 1 worker | 0.5 ms |
| 8,192 invocations | 1 worker | 5.2 ms |
| 131,072 invocations | 1, 2, 4 workers | 58.1, 33.6, 34.3 ms |
| Image 128x128 | CPU workers, WebGL2 | 10.5, 2.3 ms |
| Image 512x512 | CPU workers, WebGL2 | 91.6, 22.0 ms |

The WebGL2 time includes the upload of each bound image, the draws and the readback. Godot's own times are not comparable: its dispatch runs on the GPU, with no readback.
