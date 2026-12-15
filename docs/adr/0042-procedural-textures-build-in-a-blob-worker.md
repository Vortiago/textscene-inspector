# Procedural textures build in a blob-URL worker

- Status: Accepted.
- Amends: ADR-0034, ADR-0037 and ADR-0040. Each declined to widen the webview CSP for a
  runtime MSDF generator. This ADR opens `worker-src blob:` and nothing else, so their
  finding stands: MSDF generation also needs `connect-src`, which stays closed.
- Related: ADR-0031 (resource slices: the NoiseTexture2D slice owns the job).
- Amended by: ADR-0104 (a noise texture builds its first image on the calling thread).

## Context

The previewer rasterises a `NoiseTexture2D` on the main thread, inside the render that
first reads it. A 1024x1024 seamless field takes about a second, and the cost grows with
the pixel count, so a large texture freezes the tab.

Godot 4.6.3 does not cap the size. `set_width` and `set_height` refuse only a value of 0
or less (`modules/noise/noise_texture_2d.cpp:243`, `:252`). Godot builds a later change on
`noise_thread` and keeps the old texture until the new image is ready (`:132-139`). Only
the first build blocks (`:205`). So an off-thread build changes no pixel. It keeps the
previewer responsive.

The VS Code webview CSP is `default-src 'none'` with no `worker-src`, so a worker falls
back to `'none'`. VS Code webviews run a worker only from a `blob:` or `data:` URL: a
script from the extension's resource origin is cross-origin to the webview document.

## Decision

**Independent procedural jobs share a bounded pool of Web Workers started from
`blob:` URLs.** The webview CSP gains `worker-src blob:` and nothing else.

- **The worker fetches nothing.** Every build that ships core bundles the worker as one
  self-contained script string (`workers/bundler/`: an esbuild plugin for the webview and
  `@textscene/renderer`, a Vite plugin for the web previewer), and core creates the blob
  from it. A package user passes nothing and fetches nothing from another host. The job input arrives in a message, and the
  pixels return as a transferred buffer. So `connect-src`, `font-src` and `child-src`
  stay at `'none'`.
- **A blob worker runs only code the page itself creates.** Only the nonce'd entry and
  the extension's own chunks run in the page (`script-src`), so the directive admits no
  code that the page could not already run.
- **One job, three runners.** The job is a pure function in core. The worker runs it,
  and so does the in-thread fallback, which runs when the worker fails to start, as
  under a page policy with no `worker-src blob:`. The fallback is the synchronous build that existed before, so
  it gives the same bytes.
- **Confirmed in Chromium only.** The worker path and the fallback under a blocked `blob:`
  worker are confirmed in Chromium. WebKit and Firefox were not run.

**The loader borrows workers. The last consumer controls cancellation.** A provider has
its own loader and watches. Providers using the same worker factory share one FIFO in
the page. Each live pipeline can keep the workers warm. A content-matched build can
outlive the pipeline that submitted it when a different view still needs it. Releasing
a pipeline drops its lease. Aborting a build removes its queued request or terminates
its own worker. An unresolved factory still occupies a slot until it settles. Both the
worker connection and request ID must match before a reply can finish the current job.
The resource's existing version and hold checks decide who can apply it.

**Concurrency grows only on demand.** ADR-0104 still determines which first builds run
synchronously. Other jobs keep their full image or volume and can finish out of order.
The page leaves two logical processors for the editor and rendering where possible,
uses one worker with an absent or low hint and never starts more than four. The
[width comparison](../../scripts/perf/jobs.md#compare-worker-widths) covers the growth
threshold, reuse and measured tradeoffs. No queued job can pass a job blocked by the
128 MiB estimate for active pixel buffers. One oversized build runs alone.

**Transfer results and keep inputs available.** A noise job receives decoded settings.
Tile pixels can be a view into a texture still in use or held by another request.
Structured clone copies the backing store, leaving the original available for a local
retry even after a successful send. The job returns its newly allocated buffers once
through the worker's transfer list. There is one implementation for both execution paths.

**A large texture uploads in bands, at the site that draws it.** A built texture still
reaches the GPU in one `texImage2D`, which took 34–435 ms for 4096² RGBA in headless
Chromium. So `r3f/tiledUpload/` allocates the storage empty and fills it in row bands,
within 8 ms a frame. The bytes read back identical to three's whole upload, at the base
level and through the mip chain. The tiling wraps the exact texture a consumer draws,
because three uploads each clone separately when its sampler or colour-space settings
differ, and the 2D canvas and the 3D material slots each draw such a clone. A slot keeps
drawing its previous texture until the new one is on the GPU.

**A band never waits for the GPU.** Under SwiftShader the GPU of a 3D scene runs about a
second behind the main thread, so any call that reads GPU state back blocks for 120–230 ms.
three's `copyTextureToTexture` reads the unpack state once, so each band is instead one
`texSubImage2D` over its own rows, with the unpack state set through three's cache. The
bands still occupy memory shared with the GPU process until the GPU consumes them, and a
write blocked for 190–280 ms at 8 MiB outstanding. So at most 6 MiB is on its way at
once. Each group of writes gets a fence. The queue counts the bytes of all its levels,
then rounds up once to a multiple of 2 MiB. Several small mip levels can share one band.
One timer belongs to the active queue. After a group of writes it can check for space
once more within the same frame. It leaves at least 2 ms from the start of that frame
and skips a check when less than 1 ms remains. A full window prevents further writes
until a fence passes or the existing stall recovery releases it. The timer stops when
the queue drains, the last upload is cancelled or the canvas releases the driver.

**The canvas can link its shader while rows arrive.** A slot holds the sampler views
the draw will bind, including its raw normal and specular maps. It can start filling
them before it creates the draw. The first vertex and fragment links run in separate
tasks for the variants the commands request. An edit cancels pending work for the old
shader or layout. Changing frames on the same sheet keeps the draw and the upload.
During a sheet replacement the previous complete sheet stays visible as long as the
draw and other samplers still match.

**A material slot binds a stand-in while its map arrives.** three bakes each slot's
presence into the program, so a map that lands in an empty slot relinks the material:
539–838 ms under SwiftShader, which offers no parallel shader compile. A neutral 1x1
texture fills the slot meanwhile, so the map swaps in on the program already linked.

## Measurement

The in-frame probe `scripts/vscode/probes/blobWorkerProbe.mjs` echoes one number through
a blob-URL worker. In Chromium 141, under a copy of the webview CSP:

| Policy | Echo | CSP violations |
|---|---|---|
| without `worker-src` | blocked | 1: `worker-src`, `blob` |
| with `worker-src blob:` | `42` | 0 |

## Consequences

- **The gate proves it at the real origin.** `pnpm test:vscode:csp` runs the probe inside
  the real VS Code webview and requires the echo, zero CSP violations and zero requests
  outside the local resource origin.
- **The web gate measures long tasks in a GPU-composited browser.** `pnpm test:e2e:web`
  opens a 4096x4096 seamless texture and requires no main-thread task over 50 ms. It
  counts each task that ends after the worker's first reply and starts before the last
  detach of the texture work status. Before the reply the build is the worker's, and the
  scene's start-up tasks, such as its first program link, can still run after the status
  attaches. A worker that never replies fails the gate. An arm that sees such a task
  runs once more, and the gate judges the second run. A shared runner under load adds
  50–100 ms tasks after the reply to any scene. A build on the main thread stalls the
  second run too. Measured on two cores with three busy loops: of 6 runs, 2 showed such
  a task with over 50 ms of app script in it, and 3 quiet runs showed none. The script
  time of a task is wall time, so a starved core stretches it as well, and no per-task
  measure separates the two.

  The default headless launch composites in software: it reads the
  canvas back every frame, and the main thread waits for all queued GPU work. Two costs
  of the GPU process then show as main-thread tasks:
  - a 50–69 ms clear of the empty level. WebGL's robust resource initialisation clears
    the whole level before the first band writes to it.
  - a 30–38 ms first draw that samples the texture.

  Those arms run with `--use-angle=swiftshader`, which composites in the GPU
  process, as a browser with a GPU does. The goldens keep the default launch, because
  that backend rasterises differently (up to 59/255 on `material-metallic`). A control
  arm blocks the worker and must see a long task between the first attach and the last
  detach of the status, so the probe proves it can see one. A second control arm stalls
  the reply task and must see a long task after the reply.
- **The same texture in a `.tres` material on a 3D mesh has its own arm.** It counts in
  the same window. The material arrives in the same moment its build starts, and its
  first program link (57–106 ms) is the material showing, not the texture.
- **A CSP regression cannot hide behind the fallback.** The in-thread fallback still
  draws correct pixels, so the pixels alone cannot show that the worker is gone. The
  gate asserts that the worker answered.
- **Every material's maps upload in bands, whatever file the material is in.** A `.tres`
  material, a GridMap tile's material and a GLB import remap render through the same
  material slot as a scene's own material, so each map crosses the same draw site.
- **Runtime MSDF generation stays closed.** It needs `connect-src` for its font fetch,
  which this ADR does not open.
