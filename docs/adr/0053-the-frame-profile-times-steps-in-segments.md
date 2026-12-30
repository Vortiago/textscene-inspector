# The frame profile times render steps in segments

- Status: Accepted
- Related: ADR-0006 (the viewport mode and its Display toggles), ADR-0033 (sub-viewport passes).

## Context

A slow preview needs a number per render step: how long the shadow pass, the volumetric fog or the
compositor takes, on the CPU and on the GPU, and how many draw calls it makes. The steps nest. The
fog's prepare runs inside the shadow pass, the shadow pass inside a scene draw, and a scene draw
inside a sub-viewport pass or the compositor. WebGL 2 runs one `TIME_ELAPSED_EXT` query at a time, so nested GPU queries are not
possible. A measurement must also cost nothing while nobody looks at it.

## Decision

The Display menu has a Performance toggle, off by default and persisted like Grid. While it is on,
each top-level canvas runs a frame profile (`r3f/frameProfile/`) and the overlay shows its latest
window.

- Each call site runs its draw inside `withFrameStep`. The scope restores the outer step when the
  draw returns or throws. With no profile on the renderer, the lookup falls through to the draw.
- The profile splits the frame into segments at each marker. A segment's time belongs to the
  innermost open step, so each step reports its own time and the steps sum to the frame.
- Each segment also counts its draw calls from `renderer.info`. three resets that count at the
  start of each render, so the profile turns the reset off while it runs and resets the count once
  per frame.
- The Performance overlay, `textscene.profile()` recordings and run reports show the mean texture
  upload calls and requested texels per frame. A 16 by 8 subimage adds one call and 128 texels.
  Ordinary recordings count uploads between frames from the request, including resource commits
  before the first frame. A request during a frame excludes the rest of that frame. A saturated
  recording starts counting after the warm-up.
  A 3D upload also counts its depth. A null allocation adds a call and zero texels. Repeated writes
  count each time. Bytes depend on the texture format and compression. The profile wraps WebGL
  upload calls only while timings run.
- Each segment is one GPU timer query (`EXT_disjoint_timer_query_webgl2`). The results arrive some
  frames later, and a disjoint flag drops every frame in flight. Without the extension, the overlay
  shows CPU time only.
- The busy share divides the view's mean GPU time per frame by its mean frame interval. It covers
  commands timed in this view. Browser compositing, other views and other applications are outside
  those queries. A missing GPU sample or unusable frame interval leaves the share unknown.
- A saturated recording draws several whole frames of the live view on each display tick, including
  all frame subscribers. A fixed count keeps two runs comparable. An automatic count aims for two
  display intervals of GPU work using the latest window. A one-second warm-up runs at that count.
  Resume ordinary rendering after the last draw and collect outstanding results for up to
  two seconds by default.
- Each query belongs to the frame that issued it. Even at one frame per display tick a slow
  driver can outrun the overlay's ten-tick query window. Bound all explicit recordings by both
  frame and query count. The capture command and the editor's separate draw pass request
  `waitForGpu` to collect late results for up to ten seconds, without blocking the view. The
  editor ends its CPU sample at the last measured frame. It reports coverage for both passes.
- A background tab can stop drawing. A software renderer can take several seconds for each frame.
  For whole frames, allow three display intervals from the last window. Keep the wait between five and fifteen seconds.
  For per-call timing, allow fifteen seconds. The last window excludes the cost of the extra queries.
- The editor and `perf:record --draws` use `draws: 'only'` for the second recording.
  It skips GPU queries between draws, clears and framebuffer blits. This leaves space for late results.
  Keep one query per frame to count frames without draws. The overlay excludes these
  partial GPU times. Concurrent requests for whole frames and requests with `draws: true`
  include the gaps.
- A blit can resolve colour, depth and stencil together. Group blits by step, requested buffers
  and destination size. Each blit counts once and leaves the geometry draw count unchanged.
- A recording can request `cpuFrames` to retain each measured frame's start and duration on the
  `performance.now()` clock. They use the same boundaries as the CPU mean, including each
  extra draw in a saturated run. The CLI matches DevTools samples to these intervals. Ordinary
  recordings and the live overlay keep no timing arrays for this purpose.
- The shadow pass times its maps as Shadows wherever it runs, inside a sub-viewport pass or a
  probe capture too, since a shadow map costs the same there. A pass that draws no map times
  nothing. The shadow-map readers time as Fog, and a render a reader makes counts in Fog, so the
  fog's own passes do not multiply the counts.
- A render through the canvas's camera at the frame's top level, or in a step that wraps the canvas
  draw (`WRAPS_CANVAS_DRAW`, the compositor), is the Scene draw. A render inside another step, such
  as the 2D light pass, belongs to that step.

## Consequences

While a recording draws extra frames, the published windows, overlay and `view.status().frame`
include them. FPS measures throughput. The display can only show the last frame of a tick.
This can slow interaction, so only an explicit request with Performance on starts extra draws.
The work budget check always runs at the normal display cadence.

The busy share helps spot idle time that can let a GPU lower its clock. It cannot tell the clock
frequency. Queries can still be pending when the recording ends. The recorded share may exceed
one when work overlaps the sampling boundaries. Compare the sample counts along with the times.

A step's CPU time is the time to submit its commands, and its GPU time is the time to run them.
A step that the GPU bounds shows a small CPU time and a large GPU time.

Per-fragment fog and lighting run inside the materials, so their cost shows in Scene draw, not in
Fog. The Fog step times the fog's own passes, which a static scene skips once its volume settles.

The timer queries add a little GPU work per segment while the profile runs.

A React render of the scene tree runs between frames, so no step and no frame time holds it. The
profile counts it as a scene render instead, at each commit of `NodeDispatcher`, and the overlay
shows the count per frame. The 2D stage's camera follows a view store outside React state, so a
pan or zoom makes no scene render. A host write below a root also makes none while the root names,
canvas tint, layer ranks and root paint frames stay the same.

The work budget check (`pnpm test:perf`, `scripts/perf/`) holds the counts in CI, not the times.
It opens each budget scene in headless Chromium with the overlay on, waits until the scene has
loaded, waits until the counts stay the same over 30 frames, and fails when a scene's draw calls or scene renders, or a step's runs or draw calls, per frame
go over `scripts/perf/budgets.json`. A budget scene can hold a camera gesture on every frame
(`gesture`, `scripts/perf/cameraGestures.mjs`): a 2D pan or zoom, or a 3D orbit, pan, zoom or
freelook. A gesture that rebuilds the scene's React tree fails the check. Software GL on a shared runner gives times that change from run
to run, and the counts do not change. A step that runs more often, or a draw that goes uncached,
shows in the counts as well as in the times.

A scene has loaded once no loading status is on the page: the previewer's fixture fetch, the shell's
"Loading scene…" (the canvas has yet to draw the scene, or a resource is on its way) and "Building
textures…". A scene that is still loading draws the same work frame after frame, so the counts alone
would read it as steady.
