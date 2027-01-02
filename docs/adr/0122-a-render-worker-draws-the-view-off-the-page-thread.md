# A render worker draws the view off the page's thread

- Status: Accepted.
- Related: ADR-0042 (the blob-URL job worker), ADR-0090 (one webview script), ADR-0092 (the
  renderer's layers), ADR-0119 (the first-load hold) and ADR-0121 (the host's loading screen).

## Context

A view draws on the page's thread. A cold shader compile, a large resource edit or a heavy frame
then holds the thread that also answers the person's clicks, the panels and the editor's input.
On `demos/3d/platformer/game.tscn` a click during the first load waited up to 8.8 s, and the
longest task held the thread for 5 to 7 s.

A canvas that `transferControlToOffscreen` hands to a Web Worker draws there, and the page still
shows it. React Three Fiber renders into an `OffscreenCanvas` root. A worker has no DOM: no
`document`, no `window`, no image element and no `DOMParser`.

## Decision

**A view's stage draws in a render worker, on the canvas the page transferred. The page keeps
the scene, the view's status, the chrome and the input. A worker that fails hands the view to the
page's own canvas.**

- **One worker for a view's life.** `<TscnCanvas renderWorker>` starts it once and keeps it, with
  its GL resources, through edits, scene switches and mode switches. Each stage transfers a new
  canvas. A second view starts its own worker. Dispose ends the worker, its channel, its
  listeners and its pending requests.
- **The scene crosses as commands.** The page's scene stays the one the host writes. The worker
  opens its own copy with no source and applies each scene command in the page's order: a new
  source, a `NodeHandle.set` or a call. A file change counts as a command too, and so does a change
  to what the view draws: its options, its size, the 2D view and an editor camera pose. The worker
  commits new options at once, so an input that follows reads them. Files cross through the page's
  provider: reads, stamps, listings and watches. The page's loader follows the same files with no
  job worker, so the Resources tab lists what the page's walk reads. A synchronous
  `resolveDeclaredPath` cannot cross, so the worker starts with the resolver the page's provider
  uses.
- **The animation transport crosses.** The page's Animation panel owns the transport. The page sends
  its state to the worker when more than the playhead changes, and that counts as a command. The
  worker's players register, play, seek and report their time back through the channel, at most
  once in `REPORT_THROTTLE_MS` as on the page.
- **The status correlates.** Each report names the stage it came from and how many commands the
  worker had applied. A report from a replaced stage, or from before the last command, settles
  nothing. So a late reply never clears the update indicator, outlines no stale node and fulfils
  no new capture. The first-load hold and the loading screen read the same status.
- **Settled means shown.** An `OffscreenCanvas` frame reaches the page only after the GPU runs it,
  and a software compositor reads it back up to 1.6 s later. So the worker holds a settled report
  until a fence after the next drawn frame passes and the canvas's own next animation frame comes,
  which the browser gives only once the page shows the frame before. A later
  report with no command between them rides the same fence, so new frame numbers on every frame
  cannot hold it back on a slow GPU. The loading screen then leaves on the frame it covered. The
  stage carries a status element until then, which a capture waits for, as it reads the canvas
  from the screen.
- **The canvas is busy until its picture is final.** A settled view can still converge: after a
  change its volumetric fog adds one of 16 jitters a frame, and its reflection probes capture again
  one a frame. Each of those frames draws another picture.
  The view stays settled, so the loading screen leaves and an orbit shows no pending work. The
  worker's report says that the view converges, and the canvas keeps `aria-busy` until a report
  says it has ended. A reader of the canvas's pixels waits for that mark.
- **The busy mark ends on a view that plays.** Each pass counts the frames until its final picture:
  the fog its jitters, the probes the frames that settle a load and one for each capture. A playing
  view changes in each frame, so its count falls no further and it never converges. After 17 such
  frames, as many as a still fog takes, its picture counts as final. A change of the page, a move of
  the editor camera, a scene edit or a load starts those 17 over, so a long orbit stays busy until
  its fog has converged.
- **The page owns the browser's defaults.** The page hears the canvas, its window and its document,
  takes each default action the stage takes (wheel scroll, the context menu, a press that starts a
  navigation, the view keys, the freelook toggle) and forwards the event as data. The worker's
  stand-in element replays it to the input code with the capture and bubble phases. Pointer capture
  and pointer lock go back to the page, which owns them.
- **The 2D stage splits.** The page keeps the 2D chrome: the frame, the zoom HUD, wheel zoom, drag
  pan and the focus keys. It sends the worker each view, and the worker reports each view a frame
  draws. The chrome shows the reported view, so the frame and the world move together. The worker's
  world answers where a node stands, so the editor camera's focus reads it asynchronously.
- **The page decodes what a worker cannot.** A raster decodes with `createImageBitmap` and uploads as
  its texels, since WebGL flips no bitmap and a basic material would draw it upside down. An SVG,
  an icon or a glTF image decodes on the page, which returns the texels it reads back through
  WebGL, so the worker's texture holds the page's bytes. An OT-SVG colour glyph draws on the page
  too. Its content box, and the size of a `DPITexture` with no view box, come from a port of
  ThorVG's XML parser and loader tree, which needs no DOM and reads a document as Godot does. The page sends its URL and its touchscreen
  fact once, because the worker's location is its script's.
- **The worker draws at the page's pixel ratio.** The page sends its `devicePixelRatio` with each
  size, and each resize passes the stage's ratio to R3F: R3F's default reads `window`, which a
  worker lacks, and gives 1.
- **The page's frames pace the worker's.** A worker's own animation frames follow neither the
  refresh rate the display picks nor a page that idles. So the worker asks the page for a frame,
  and draws at most one frame for each page frame, on its own next animation frame. When the
  worker queues that draw it also asks for the next page frame. Waiting until the draw starts
  can miss a refresh when the two clocks tick together. The worker keeps at most one early
  reply. A callback can use that reply to queue its next draw, then cancel it. The worker
  waits for the callbacks to finish before requesting another page frame and discards any
  unused reply when idle. The `frame pacing` gate
  scenario slows the page's frames and checks the worker's.
- **A lint rule guards the worker.** View code names no bare DOM global and makes no three image
  loader. It reads `globalThis.<name>` where the global may be missing.
- **The webview runs one script.** VS Code's service worker answers no request a worker makes,
  so the host posts the webview script's bytes to each document that asks, as a plain byte view:
  VS Code serialises a Node `Buffer` through its `toJSON`. The document asks, not the host, as VS
  Code can load a webview's document again on its own. Each worker runs them from a
  `blob:` URL, and a worker the page started earlier waits for them. The script branches on
  `document`. So the CSP stays `worker-src blob:`, and the bundle holds one renderer.
- **The web previewer shares its chunks.** The worker is a second entry of the page's own build, so
  the browser downloads each chunk once. Vite's preload helper reads `document`, so a chunk the
  worker reaches preloads nothing, the page links one stylesheet, and the build fails when a worker
  chunk keeps a preload. The worker loads the In-game view on demand, as the page does. The entry
  starts the worker before it imports the app, so the two load their chunks at the same time.
- **Recording reaches the worker.** `textscene.profile()`, `effectStages()` and Record run record
  the worker's views through the channel. Chrome gives a worker no JS Self-Profiling API, so a run
  in the worker says so in place of the function table, and `?renderThread=page` records one.
- **The worker's log prints on the page.** The host installs its log adapter on the page, and the
  worker's module graph has none. So the worker sends each log line with its level, its arguments as
  texts, and the page logs it at that level. Both threads can parse one scene text. So the warnings
  of a parse cross with the name of that text, and the page prints them once.
- **A restored context draws as before.** A context the browser restores keeps no object or state
  of the lost one, on either thread. Code that patches three's state patches the new state, and an
  object that may outlive a restore deletes through `deletionOf`, which a lint rule enforces. The
  `context restore` gate scenario loses and restores the context on both threads. The view is
  pending from the loss until a frame after the restore's React commit, which redoes the lost work.
- **The fallback is the page's thread.** A worker that does not start, a canvas that does not
  transfer, a worker with no WebGL2 context and a worker that throws each log the reason as an error
  and mount the page's canvas. The visual harness fails a capture that logs an error, so no baseline
  hides a failed worker. `?renderThread=page` in the web previewer draws on the page, so a
  measurement compares the two.

## Consequences

- The page answers input while the worker compiles and draws.
- The 2D chrome shows a view one message after the person moves it, together with the world.
- A lazy chunk the worker also reaches loads its imports after it, not in parallel, on the page too.
- A run recorded in the worker has no function table.
- A gate probe for the worker runs in the worker. The gate starts each page worker from a script
  that runs the probe first, since Playwright reaches a worker only after it starts.
- A software compositor filters a canvas that has alpha, on the page and in the worker. A screenshot
  of the canvas then differs from its drawing buffer by 1/255 over part of the frame, and by more at
  edges. `createCaptureContext` sets `image-rendering: pixelated` on the canvas, so each row of a
  golden is a row of the drawing buffer. `captureImage` reads the same bytes on both paths.

## Measurements

Five runs each, medians, SwiftShader in the cloud container (`scripts/perf/responsiveness`).

| Scene | Path | First frame | Main thread blocked during load |
| --- | --- | --- | --- |
| lit fixture | page (main) | 2,410 ms | 1,181 ms |
| lit fixture | worker | 2,290 ms | 91 ms |
| platformer | page (main) | 2,538 ms | 1,184 ms |
| platformer | worker | 2,412 ms | 121 ms |

After the load, input latency is 16 ms on both paths. A shader include edit (`perf:edits`) shows
in 131 ms on the page and 132 ms in the worker. A 6 MB PNG edit shows in about 800 ms on the page
and about 850 ms in the worker.
