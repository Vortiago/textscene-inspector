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
  source, a `NodeHandle.set` or a call. A file change counts as a command too. Files cross through the page's provider: reads, stamps,
  listings and watches. A synchronous `resolveDeclaredPath` cannot cross, so the worker starts
  with the resolver the page's provider uses.
- **The status correlates.** Each report names the stage it came from and how many commands the
  worker had applied. A report from a replaced stage, or from before the last command, settles
  nothing. So a late reply never clears the update indicator, outlines no stale node and fulfils
  no new capture. The first-load hold and the loading screen read the same status.
- **The page owns the browser's defaults.** The page hears the canvas, its window and its document,
  takes each default action the stage takes (wheel scroll, the context menu, a press that starts a
  navigation, the view keys, the freelook toggle) and forwards the event as data. The worker's
  stand-in element replays it to the input code with the capture and bubble phases. Pointer capture
  and pointer lock go back to the page, which owns them.
- **The 2D stage splits.** The page keeps the 2D chrome: the frame, the zoom HUD, wheel zoom, drag
  pan and the focus keys. It sends the worker each view, and the worker reports each view a frame
  draws. The chrome shows the reported view, so the frame and the world move together. The worker's
  world answers where a node stands, so the editor camera's focus reads it asynchronously.
- **The page decodes what a worker cannot.** A raster decodes with `createImageBitmap`. An SVG,
  an icon or a glTF image decodes on the page, which returns the texels it reads back through
  WebGL, so the worker's texture holds the page's bytes. An OT-SVG colour glyph draws on the page
  too. Its content box, and the size of a `DPITexture` with no view box, come from a port of
  ThorVG's XML parser and loader tree, which needs no DOM and reads a document as Godot does. The page sends its URL and its touchscreen
  fact once, because the worker's location is its script's.
- **A lint rule guards the worker.** View code names no bare DOM global and makes no three image
  loader. It reads `globalThis.<name>` where the global may be missing.
- **The webview runs one script.** VS Code's service worker answers no request a worker makes,
  so the host posts the webview script's bytes once a document. Each worker runs them from a
  `blob:` URL, and a worker the page started earlier waits for them. The script branches on
  `document`. So the CSP stays `worker-src blob:`, and the bundle holds one renderer.
- **The web previewer shares its chunks.** The worker is a second entry of the page's own build, so
  the browser downloads each chunk once. Vite's preload helper reads `document`, so a chunk the
  worker reaches preloads nothing, the page links one stylesheet, and the build fails when a worker
  chunk keeps a preload. The worker loads the In-game view on demand, as the page does. The entry
  starts the worker before it imports the app, so the two load their chunks at the same time.
- **Recording reaches the worker.** `textscene.profile()`, `effectStages()` and Record run record
  the worker's views through the channel.
- **The fallback is the page's thread.** A worker that does not start, a canvas that does not
  transfer, a worker with no WebGL2 context and a worker that throws each log the reason and mount
  the page's canvas. `?renderThread=page` in the web previewer draws on the page, so a measurement
  compares the two.

## Consequences

- The page answers input while the worker compiles and draws.
- The 2D chrome shows a view one message after the person moves it, together with the world.
- A lazy chunk the worker also reaches loads its imports after it, not in parallel, on the page too.
