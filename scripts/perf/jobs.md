# Trace a procedural texture to its first frame

Open **Performance → Procedural jobs** in either preview and choose **Record future jobs**.
Edit a texture dependency. Each job shows the revision that requested it and the time spent
queuing, building, applying and uploading the result. Times and bytes in this section cover
the recording since it started. **Stop and clear** discards it. For a cold load, use the command
line or start recording before mounting a view.

![Performance showing one procedural job, its worker, upload bytes and first frame](jobs.png)

## Capture a cold opening

Run from the repository root with the workspace dependencies and Chromium installed.
The web command builds the preview. When repeating a measurement of an unchanged build,
`VISUAL_SKIP_BUILD=1` reuses it.

```sh
run=$(mktemp -d)
pnpm perf:record unit-canvas-shader-tile-runtime-atlas.tscn --uploads --jobs --job-events --out "$run/atlas.json"
pnpm perf:record unit-noisetexture2d-4096-seamless.tscn --uploads --jobs --job-events --out "$run/noise.json"
pnpm perf:record unit-color-rect.tscn --uploads --jobs --out "$run/empty.json"
```

`--jobs` enables a scene recording. Add `--job-events` to include individual job uploads.
Omit both flags for a control with `profile.mode` set to `off` and a null trace.
An active recorder on the plain rectangle returns a versioned trace with `summary.jobs`
equal to zero. A missing recorder or revision mismatch fails a requested recording.

The render worker reports job times relative to the page's time origin, so jobs, uploads
and page status share a clock. Keep the same rendering thread for both recordings.
To measure page rendering, add `--render-thread page` to both commands, including a control
without `--jobs`. `perf:compare` rejects mismatched threads or clock origins within a trace.

The separate [upload probe](textureUploads.md) still measures all 2D uploads of the preview and
the long-task window from the first successful worker reply through the final status detach.
A padded atlas can account for only part of that total. A 3D job submits texels through other
WebGL calls. A synchronous first image can have a job and zero worker replies.

On Linux, check a synchronous build under CPU contention after building the web preview.
Run `taskset -pc $$` to see the allowed CPUs and substitute two of them below.

```sh
VISUAL_SKIP_BUILD=1 taskset --cpu-list 2,3 pnpm perf:record unit-sprite2d-noisetexture-tres.tscn \
  --uploads --jobs --job-events --out "$run/sync.json"
```

Before any edits, expect one job with a `sync` attempt, one delivery and `summary.stale`
equal to zero. React can commit the view in a later task. Its first frame should retain
the request time from before execution.

## Replay single and rapid saves in both hosts

Make two small, editable projects outside the repository. The first uses a shaded tile atlas,
a 128² image and three independent 512² fields. Change `--fields` from 1 to 16 to vary the
amount of independent work. The second starts with a 32³ fog texture. Both plans replace a
nested dependency once and then write three successive versions of it. The delays requested
after the first two writes are 100 and 40 ms.

```sh
node scripts/perf/jobPlan.mjs "$run/mixed" --fields 3
pnpm lint:fixtures "$run/mixed"
node scripts/perf/jobPlan.mjs "$run/volume" --volume
pnpm lint:fixtures "$run/volume"
pnpm --filter textscene-inspector build
pnpm perf:edits "$run/mixed/plan.json" --host web --render-thread page --jobs --job-events --out "$run/web-mixed"
pnpm perf:edits "$run/mixed/plan.json" --host vscode --render-thread page --jobs --job-events --out "$run/editor-mixed"
pnpm perf:edits "$run/volume/plan.json" --host web --render-thread page --jobs --out "$run/web-volume"
pnpm perf:edits "$run/volume/plan.json" --host vscode --render-thread page --jobs --out "$run/editor-volume"
```

Use [your own replay plan](README.md#replay-your-own-saves) with the same commands. VS Code
is the default host and observes real writes to a scratch project. Web opens that copy in an
isolated preview, sends the root scene through `scene.setSource` and dependencies through
the web upload handler. Each plan keeps one preview open. After each step, the new image must
differ from the previous image and match a fresh, uninstrumented render of the cumulative
project pixel for pixel. The output directory preserves screenshots and `edits.json`.
Compare builds within a host, since a desktop webview and web browser can use different drivers
and canvas sizes.

VS Code needs one free port for the live editor and one more per edit, starting at 9520.
Each launch checks its port before opening an editor. If a previous run still holds a port,
close its editor or use `--port` to select a free consecutive range. Every versioned replay
requires a SHA-256 digest for each replacement and zero pixels different from its fresh render.

Use literal file names in the replay plan and in `res://` paths. For example, `20%20roughness.tres`
and `20 roughness.tres` are two different files. The web preview encodes each path segment when
requesting the file, then applies edits under its original project name.

Dependency edits can leave the scene revision unchanged. Use the ordered
`profile.samples` array. The opening comes first, followed by one entry per edit.
Each gives its `atMs`, revision, dimensions, decoded RGBA SHA-256 and the `jobIds`
first observed in that window when enabled. `profile.sample` is the final sample,
including the full trace. The corresponding cold images are in `profile.fresh`.

The comparison counts a build, its attempts and its final outcome in the window where it
started. Uploads and first draws count in the window where each happened. An initially hidden
sprite can have a build on opening, its first draw in **Show**, then more uploads when its
filter changes. For a 267 × 241 NoiseTexture2D these three windows had 0, 9 and 9 uploads
on both hosts. Starting with the sprite visible gave 9, 9 and 9. Both runs had one build.
Only the window with the first draw gets its request-to-frame time. This can include time
spent hidden. Write-to-frame times start at that window's first write.

With `--jobs` alone, `profile.samples[i].submissions` lists the additional calls, bytes,
CPU time and last submission end for each job and delivery active in that window.
Adding `--job-events` records individual calls in `profile.sample.trace.uploads` across
the whole replay. The comparison groups those calls into windows by `atMs`. Older
recordings without either detail are comparable when each delivery's calls fit in one window.

For example, read the jobs started by the last burst.

```sh
node --input-type=module -e '
  import {readFileSync} from "node:fs"
  const {profile, edits} = JSON.parse(readFileSync(process.argv[1], "utf8"))
  const {jobIds, revision} = profile.samples.at(-1)
  console.log(edits.at(-1).label, revision, edits.at(-1).freshDiffPixels)
  console.table(profile.sample.trace.jobs.filter(job => jobIds.includes(job.id)),
    ["id","kind","outcome","queueDepth","queueMs","endedMs","appliedMs"])
' "$run/web-mixed/edits.json"
```

In one mixed replay all three samples had revision 4. The web burst cancelled two jobs
with a combined 148.3 ms in flight. VS Code cancelled one with 198.0 ms in flight.
Both edits matched the corresponding fresh images on both hosts. File notifications can
coalesce and a worker can finish between writes, so counts and timings can vary.

Web `timing.startMs` marks the first call after preparing the input. `writeOffsetsMs` gives
the actual start of each save relative to it, and `applyMs` measures the synchronous calls.
`screenshotMs` includes waiting for the canvas and capturing the image. Use
`writeToFirstJobFrameMs` and `writeToLastJobFrameMs` in the comparison to see when
the first and last results first appeared in a reported frame. VS Code marks the webview
before writing on the driver clock. Its corresponding `MinMs` and `MaxMs` metrics bound
the gap by `roundTripMs`, as for [write to ready](README.md#replay-your-own-saves).
The desktop comparison counts work from the first scene or dependency notification in the webview.
For a new build drawn in that save's final revision, the view waits for delivery before reporting ready.
An upload, a draw or a later reveal of a cached image can follow that signal.
A burst also gives the time from the last write to the last result's first frame when observed,
even if both writes started on the same clock tick.
A job with no matching frame contributes no frame latency.

### Replay a shaded tile atlas

Generate one or two TileMapLayers with separate TileSets sampling one 1024² NoiseTexture2D.
Both use the canvas shader and tile map from the runtime atlas fixture.

```sh
for layers in 1 2; do
  plan="$run/tiles-$layers"
  node scripts/perf/jobPlan.mjs "$plan" --tiles "$layers"
  pnpm lint:fixtures "$plan"
  for host in web vscode; do
    pnpm perf:edits "$plan/plan.json" --host "$host" --render-thread page --jobs --job-events --out "$plan-$host"
  done
done
```

After opening, the saves move the first layer, change the noise seed, change the shader mix,
shrink the first source's regions from 512² to 450², then restore them and move the layer.
Count `padded-atlas` jobs in each sample's `jobIds`. A move or shader change needs no new
pixels. The second layer keeps the original layout available for the final save.
Count uploaded bytes separately because an existing texture can upload again. For the
commands above, sum `bytes` in `profile.sample.trace.uploads`. For compact recordings,
sum `uploadBytes` across all `profile.samples[i].submissions`.

During a seed edit the layer can keep drawing the previous sheet if the image dimensions,
grid, populated cells, tile sizes and copy order stay the same. A change to that layout
holds the draw until its new pixels are ready. Revealing a hidden layer during that wait
gives the previous sheet no first frame. A shaded tile or sprite switching to another
resource also waits for its new pixels, even if a second item has started uploading them.

In one Chromium replay, the recorded serial build and pooled build with atlas reuse
matched on every image. All ten edits matched fresh loads. In opening and save order
we measured the following work, with upload bytes summed across all six states.

| Layers | Padded builds before | Padded builds with reuse | Recorded upload bytes before → after |
| --- | --- | --- | ---: |
| 1 | 1 / 1 / 2 / 1 / 1 / 1 | 1 / 0 / 1 / 0 / 1 / 1 | 32,858,816 → 15,950,272 |
| 2 | 2 / 2 / 4 / 2 / 2 / 2 | 1 / 0 / 1 / 0 / 1 / 0 | 70,903,040 → 11,723,136 |

### Compare web saves with job recording off

Use the current replay scripts for both measurements. Older builds of main can edit the
root scene through `scene.setSource`. Generate a plan that keeps all four textures in the
scene. The mixed and volume plans above edit nested files and require both web builds to
expose `textscene.uploadResource`.

```sh
node scripts/perf/jobPlan.mjs "$run/control" --pool 4
pnpm lint:fixtures "$run/control"
# With the control web build in place
VISUAL_SKIP_BUILD=1 pnpm perf:edits "$run/control/plan.json" --host web --out "$run/before"
# Replace it with the candidate web build and reuse the same plan
VISUAL_SKIP_BUILD=1 pnpm perf:edits "$run/control/plan.json" --host web --out "$run/after"
pnpm perf:compare "$run/before/edits.json" "$run/after/edits.json" --out "$run/status.json"
```

With or without `--jobs`, web `timing.statusClearMs` measures from the first write until
the last observed clearance of both **Loading scene** and **Building textures** through
capture. A status still active at the final write counts. A wave already over at that
write does not. If no clearance was observed or work still shows, the value is `null`.
For each edit with a measurement in every run, `perf:compare` gives `writeToStatusClearMs`
and, for bursts, `lastWriteToStatusClearMs` from the final write. The change in shell
feedback gives no direct timing for a draw, GPU completion or display presentation.
`writeToScreenshotMs` includes the capture harness's wait for stable canvases.

## Compare worker widths

Use the same built browser preview and desktop extension for every launch. The default
`--host both` runs each host separately. For one host use `--host web` or `--host vscode`.
For an individual recording, both `perf:edits` and `perf:record --uploads` accept
`--jobs --job-width 1`, `2`, `4` or `auto`. Omitting the width uses the ordinary automatic policy.

```sh
run=$(mktemp -d)
node scripts/perf/jobPlan.mjs "$run/four" --pool 4
pnpm lint:fixtures "$run/four"
node scripts/perf/jobPlan.mjs "$run/one" --pool 1
pnpm lint:fixtures "$run/one"
node scripts/perf/jobPlan.mjs "$run/medium" --pool 1 --size 384
pnpm lint:fixtures "$run/medium"
node scripts/perf/jobPlan.mjs "$run/tiny" --pool 1 --size 128
pnpm lint:fixtures "$run/tiny"
node scripts/perf/jobPlan.mjs "$run/mixed" --fields 3
pnpm lint:fixtures "$run/mixed"
pnpm --filter @textscene/web-previewer build
pnpm --filter textscene-inspector build
for plan in four one medium tiny mixed; do
  VISUAL_SKIP_BUILD=1 pnpm perf:pool "$run/$plan/plan.json" --host both --samples 4 --out "$run/$plan-runs"
done
```

`--pool 4` draws four independent seamless 1024² fields with seeds 7 through 10. A fifth
sprite uses the first texture. **warm** changes every seed by 100. **burst** replaces the
first seed with 207, waits 150 ms and saves 307. **remove** drops the extra sprite while
the first still draws the shared image. `--pool 1` omits the extra consumer and removal.
Vary `--size` from 2 through 4096 to locate a crossover on your hardware. The generator
excludes 1×1 fields because these seed changes produce the same white pixel. Inspect the trace
to see whether a small opening ran synchronously and whether the earlier save completed
or was cancelled. The mixed plan includes a small atlas queued alongside larger fields.

The command draws each view on the page's thread and runs serially, interleaving hosts in each round. Widths start in the order
1, 2, auto, 4. Four rounds balance positions and preceding widths. The default is three
rounds. `runs.json` checkpoints the order, inputs and each attempt. Each launch retains
its own log, screenshots and `edits.json`. A failed launch leaves the others running
and the command exits unsuccessfully at the end.

Repeat the same command with `--resume` to validate the saved recordings. Before any
retry, the command stages the project once and checks the replay hash and the ordered
final save hashes. The replay hash covers the original project, scene, edit targets,
intermediate saves and their delays. Every host and width must match those inputs.
A changed workload stops the comparison. Restore the files or use a new output folder.

The command retries failed launches and replaces missing or invalid recordings.
Each retry gets a new directory and keeps the previous attempt in `runs.json`.
The affected host's summary stays unavailable until all its recordings pass comparison.
Keep the build, machine, plan and files unchanged.

Each complete host gets a `web.json` or `vscode.json`. Check `images` for the ordered RGBA
hashes. Each `comparisons` entry pairs width 1 and the requested width by round and retains
the file names, setup, build IDs, policies and per-stage results from `perf:compare`.
Read `before` and `after` for the medians, `beforeP90` and `afterP90` for nearest-rank p90,
and `series` for each pair in order. The comparison checks equal images, including fresh
loads after each edit, equal host and hardware within a comparison, and a fixed build.
A recording with no successful worker, a local retry or a failed job cannot demonstrate
a worker speedup. Use an individual recording to inspect fallback behavior.

For a low-core control, choose CPUs from `taskset -pc $$` on Linux and constrain the
whole launch. Check the observed `policy.hardwareConcurrency` in **both** hosts and
compare the control with its own serial run. If the browser reports two processors,
every requested width should have effective width one.

```sh
VISUAL_SKIP_BUILD=1 taskset --cpu-list 2,3 pnpm perf:pool "$run/four/plan.json" \
  --host both --samples 4 --out "$run/two-cpus"
```

### Why allow four workers

Repeat the **four** and **tiny** plans above with `--samples 12`. On 15 December 2026 we ran
those controls on a shared Linux i7-8700T with 12 logical processors. Chromium 159 used a
Quadro P620, VS Code 1.150 used llvmpipe. The build was `517061637` plus recording and pooling,
before the refinements to shared draw timing, packed textures and tile atlas reuse.

The table gives median / nearest-rank p90 milliseconds from saving all four seeds to the
first reported draw of the last new texture. VS Code uses the upper bound.

| Host | 1 | 2 | 4 | Auto |
| --- | ---: | ---: | ---: | ---: |
| Chromium | 1993 / 2605 | 1128 / 1589 | 832 / 1196 | 874 / 1037 |
| VS Code | 2703 / 3191 | 1622 / 2055 | 1191 / 1455 | 1134 / 1277 |

Auto reached four simultaneous executions and beat serial in all 12 warm pairs per host.
All 288 live saves matched fresh images. The simultaneous reservation rose from 12.4 to
49.5 MiB. Median peak renderer RSS went from 335 to 350 MiB in Chromium and 529 to 532 MiB
in VS Code. Forced four and auto used the same width. Their timings show run-to-run variation.

The 128² control opened synchronously and started its only worker on the first save.
For that save, the paired median change from serial to auto was −1.0 ms in Chromium and
+1.6 ms in VS Code, with no consistent advantage. On the two-CPU control, all 32 launches
used one worker with zero overlap and matching pixels. The 65,536-texel growth threshold
and CPU and memory caps are conservative choices. The crossover depends on the workload
and machine.

### Read the scheduling measurements

- `policy` gives the requested and effective worker limits, the browser's CPU hint,
  the byte ceiling and the automatic growth threshold. The limit allows at most four
  workers and leaves two logical processors free where possible. An absent, invalid
  or small hint gives width one. Automatic selection reuses an idle worker or starts a
  second worker when the next job or an active one touches at least 65,536 source texels.
  This lets a small atlas pass through while a large field is busy, and keeps a burst of
  tiny builds on one worker when the pool is cold. A numeric request bypasses only the
  growth threshold.
- `schedule.active` counts jobs occupying slots at dispatch, including starting workers.
  `schedule.cold` means acquiring a new worker. `attempts[].workers` counts live workers
  at posting or a failed start. Local and synchronous attempts use zero. Synchronous
  first builds, requests cancelled before dispatch and fallback on a missing scheduler
  have no schedule. The panel shows these counts separately.
- A worker factory has 10 seconds to return a worker. On timeout the active job records
  `start-failed` and retries locally. A cancelled job stays cancelled. The pending factory
  still counts toward the worker limit, but its slot can run queued work locally under
  the same memory limit. A late worker is discarded. The deadline ends at acquisition
  and never limits execution after posting.
- `jobColdStartToExecutionMs` is the longest observed interval from dispatch to actual
  execution on a newly acquired worker. It includes script startup after posting.
  `jobWarmQueueMs` sums waits for jobs that reuse a worker. `jobQueueMs` sums all waits,
  including the first lazy scheduler load. `jobPeakLiveWorkers` and `jobPeakActive`
  describe capacity and occupancy. `jobPeak` and `jobOverlapMs` describe measured work.
  Overlap is the wall time when at least two measured executions ran at once. It includes
  any synchronous work. Short overlaps can reflect independent clock rounding.
- `jobElapsedMs` spans the earliest queue entry through the last result or cancellation
  for jobs begun in that window. `jobThroughApplyMs` extends through wrapping.
  Compare `openingLastJobFrameMs` and the write-to-frame measures for visible effects.
  `jobDiscardedInFlightMs` includes attempts that ended before returning a measurement.
- `schedule.bytes` estimates one job's pixel storage and `inFlightBytes` the total reserved
  at dispatch. `jobScheduledBytes` sums job reservations. `jobPeakReservedBytes` is their
  peak simultaneous estimate. Count normalized floats, grayscale samples including skirts,
  seam blends, volume gathers, gradient and normal outputs and mip levels. Atlas reservations
  include the whole borrowed backing store, a clone for the worker and padded output in
  the same element format. The 128 MiB limit applies to concurrent pixel buffers. A larger
  job runs alone. Engine, worker runtime, scene cache and GPU allocations are outside it.
  A reservation lasts until the job ends, including any local retry. The CLI checks
  simultaneous reservations against the recorded occupancy, width and byte limit
  on the page clock. A dispatch and release can share a rounded timestamp.
- On Linux the CLI samples `VmHWM` for renderer processes of the isolated browser after
  each live capture. `memory.rendererCount` counts these renderers. `peakRendererRssBytes`
  gives the highest individual resident memory high-water mark since launch, including
  workers in that process. Keep separate renderer peaks separate. This cannot identify
  worker-only memory, GPU use, heap size or a simultaneous machine total. Other platforms
  and unavailable readings give `null`. The host report's `memory` takes the highest
  available reading per run and reports coverage, median and p90 across runs.
- Each launch's `activity` in `runs.json` includes wall time, logical processors and the
  parallelism available to Node. CPU busy percentage and Linux CPU waiting pressure
  appear when available. They cover the machine during the launch, including controls
  and unrelated work. Check them when comparing runs under contention.

## Read the same records in code

In the browser console or the VS Code preview's webview console, run
`await textscene.scene.recordJobs()`, make edits, then run
`const { revision, trace } = await textscene.sampleJobs(true)`.
The argument requests individual upload events. Each call returns a detached snapshot
and the revision of the scene that drew it. The trace is null when recording is off.
The page and worker count changes to their own loaded trees independently. Compare
job revisions to the returned revision. Worker timestamps use the page's clock so a replay
can compare them with the start of a save. The synchronous `textscene.scene.jobs(true)`
can return an older report published on the worker's last update.
A second start begins an empty trace. It skips cached results and jobs already in flight,
including builds a view joins after the restart. `await textscene.scene.recordJobs(false)` stops it.
To arm a tab before its next opening, set
`sessionStorage.setItem('tsi.recordJobs', 'true')` and reload. Clear the setting with
`sessionStorage.removeItem('tsi.recordJobs')`. The shell stays off by default if storage is blocked.

On web, `textscene.uploadResource('res://textures/field.tres', file)` replaces a dependency
with a browser `File`. Pass `null` to clear that override in the active project. Use a canonical
path within the project. Re-read `textscene` after changing scenes. With Performance on,
`await textscene.profile({ frames: 60, jobEvents: true })` also includes a scene snapshot in
each view's `jobs` at the end of its measured CPU frames. It can include work before this frame window.
Starting, restarting or clearing the job recorder leaves a frame recording running and keeps
the link for a completed run. A frame recording that spans such a switch omits `jobs`.
The next uninterrupted frame recording includes the new timeline while recording is on.

For [renderer package clients](../../apps/textscene-renderer/guide/README.md#record-procedural-jobs),
await `scene.recordJobs()` before mounting the first view. The returned scene snapshot is exactly the
version 1 object under `profile.sample.trace` in the CLI. Job and view IDs are local to the page.
Trace records contain numbers and fixed labels, with no project paths, source, pixels or error messages.
Keep screenshots and the host's own logs private as appropriate.

## Interpret a trace

All times are milliseconds. Marks use the page's performance clock, identified by
`timeOrigin`. `startMs` and `endMs` bound a snapshot. A null timing
means no measurement was available. A measured interval can round to zero.

| Record | How to read it |
| --- | --- |
| `jobs[]` | A logical build has an `id`, `kind`, `outcome` and one or more deliveries. A cache hit starts no job. Views sharing a build keep one job and separate deliveries. |
| Queue | `queuedMs` marks the request. `queueDepth` counts queued and running jobs at pool entry. Zero means the pool was empty. A null depth means the pool never measured it, including a pending scheduler import, cancellation before entry, synchronous build or local fallback after an import failure. `queueMs` ends at the first attempt or cancellation. A pre-dispatch cancellation has no attempts. |
| `attempts[]` | Each worker, in-thread fallback or synchronous first build has its own path, worker count, start, end and outcome. A failed worker start, send or worker error can lead to another attempt for this same job. |
| Startup | `startupMs` covers worker acquisition up to posting or the in-thread wait up to execution, including lazy loading. A failed start or cancellation before posting counts the entire attempt. A failed send counts only the time before the send began. A worker can still be loading its script after posting. |
| Execution | `executionMs` measures the job function on the executing thread. `executionStartMs` aligns its time origin with the page. `residualMs` is the post-to-reply round trip less measured work. It can include startup, copying, scheduling and message delivery. Independent clock rounding can give a small negative residual. |
| Data size | `inputBytes` and `outputBytes` count binary backing stores, including the whole store behind a subarray. Attempts split copied and transferred bytes by direction. Metadata is excluded. In-thread work moves no message buffers. |
| Application | `endedMs` marks result arrival or local completion. `applyStartMs` and `appliedMs` bracket wrapping the result in a texture. `jobApplicationMs` includes waiting after arrival. |
| `deliveries[]` | `index` identifies a request within the job. `view`, `revision` and `requestedMs` give its origin. `deliveredMs` marks receipt. `staleMs` marks the last holder leaving before a draw, even partway through upload. A later request for the cached result gets a new index and start time, even at the same revision. `staleReplies` counts discarded replies for a previously sent job. |
| Upload | Image and mip backing buffers identify WebGL submissions for this view. `firstUploadMs`, `lastUploadMs`, `uploads`, `uploadBytes` and `uploadCpuMs` cover calls to submit those texels. If more calls follow the first frame, `lastUploadAtFrameMs` preserves the last submission end known at that frame. Optional `uploads[]` entries give the job, delivery index, view, revision, start, bytes and CPU duration of each call. |
| Frame | `firstFrame`, `frameRevision` and `frameMs` come from the first reported view frame whose draw bound the result. A held or blank frame gives no credit. Neither a WebGL call returning nor a reported draw measures GPU completion or display presentation. |

Synchronous import steps such as mesh LOD generation run once on the loading thread.
The importer receives the result at `endedMs`. The comparison counts execution time
in the edit that contains the whole step, from `queuedMs` to `endedMs`. These steps
have no texture application, delivery, upload or first sampled frame.

An AtlasTexture crop, a copy with reversed rows and a frozen animated frame keep their source
job through the copy. Upload bytes count the actual submitted levels, so a crop can upload
less than the original sheet. If a view also uploads the sheet, both submissions count.

When a draw samples a NoiseTexture2D through another texture, `frameSource` identifies the
route. The first frame can have zero direct uploads. A direct draw in the same frame takes
precedence. Each upload counts against the job that produced the submitted pixels.

| `frameSource` | Use on a submitted draw |
| --- | --- |
| `padded-atlas` | A TileSetAtlasSource samples a padded sheet or crop. `frameJob` gives the ID of the padded job, which owns the upload. Both jobs record that draw in the same view. |
| `light-atlas` | A canvas draw selects the PointLight2D texture. |
| `decal-atlas` | A 3D surface draws with a Decal map in the colour or linear atlas. |
| `projector-atlas` | A 3D surface draws with an OmniLight3D or SpotLight3D projector. |
| `area-light-atlas` | A 3D surface draws with an AreaLight3D texture. |

The shared atlas uploads stay in the page totals. The recorder checks the selected rows,
render layers, 3D draw bounds and bound atlas views. As with direct textures, a first frame
reports a submitted draw and makes no claim about how many pixels passed the depth test.

Two slots in one view can request the same pending texture at different revisions. Each
keeps its original request time. Each upload counts once, against the earliest live delivery.
When several live requests share a draw, `uploadDelivery` on a request identifies the other
delivery whose upload supplied that frame. Removing one slot before the draw marks only its
request stale. A cached reuse after all holders leave before the first draw starts a separate delivery.
If the texture is still resident in that view, `uploadDelivery` points back to the stale uploader.
The return gets its own first frame and the original upload keeps its time and bytes. A first
submission by the returning or sharing request after that draw has `lastUploadAtFrameMs: null`.
Further reuse of an already drawn result keeps its first frame.

While any scene records, each pending noise or padding build carries its own timing. A scene
includes that build only when a view requests it during the recording. If another scene
queued the work, even with recording off, the first local `requestedMs` can follow `queuedMs`.
The CLI captures one scene per page and checks that its first request precedes or coincides
with queuing.

A scene that begins recording after noise starts can still record the padding that follows.
Restarting at the same clock tick also excludes work already in flight. Joining only after
the result entered the cache brings no earlier job into the recording. If a participating
scene stops waiting before another receives the result, its original recording can follow
a cached return without adding a second build. Stopping or disposing the last recording
scene turns off timing for new builds. A synchronous first image belongs to its own view.

`summary.peak` is the highest number of overlapping **measured** executions.
`summary.overlapMs` counts elapsed time with at least two such executions.
Synchronous builds and in-thread retries share the page thread. Their waits can overlap,
but their executions run one at a time.
`measured` gives coverage and `executionMs` sums those durations. Overlapping stages can
sum to more than elapsed time. A cancelled build or a successful result stale for every
request in the recording scene counts once in `discarded`. A different scene can still use
the same build. Its requests stay private to its own recording.
`discardedInFlightMs` sums the elapsed attempt spans,
excluding queue time. `discardedMs` sums measured lost execution only and stays null if
none was measured. `discardedUnmeasured` counts unknown attempts, including a terminated
worker with no reply. A stale request alongside a live one leaves the shared build useful.

A scene keeps at most 512 jobs, 512 deliveries and 4,096 detailed submissions. A nonzero
`overflow` indicates omissions. Start a fresh recording for a smaller run before comparing.

## Compare builds and estimate recording overhead

Use one host and workload throughout. Supply control then candidate for each pair, even if
you alternate their execution order. Keep the recording mode and build fixed on each side.
For an implementation change enable the same detail on both sides. An off/on comparison
uses common metrics only. A missing stage contributes no timing comparison.
The control records `openingSampleMs` when the page requests the sample. With live job
recording it measures through the end of the snapshot, including any wait for the drawing
thread to take it. That difference contributes to the overhead estimate.

```sh
pnpm perf:record unit-noisetexture2d-tiled.tscn --uploads --render-thread page --out "$run/off.json"
pnpm perf:record unit-noisetexture2d-tiled.tscn --uploads --render-thread page --jobs --job-events --out "$run/on.json"
pnpm perf:compare "$run/off.json" "$run/on.json" --out "$run/overhead.json"
pnpm perf:edits "$run/mixed/plan.json" --host web --render-thread page --out "$run/web-control"
pnpm perf:compare "$run/web-control/edits.json" "$run/web-mixed/edits.json"
```

`perf:compare` keeps raw series, per-side medians and p90s and paired differences. It checks the host,
browser, CPU, GPU, build consistency, workload digest, dimensions and image hashes. It also
checks complete samples, delivery ownership, stage order, per-save job IDs and summary totals.
For a cold opening, each successful worker reply must fall between its post and receipt, in receipt order.
The page probe can include unrelated workers. Its worker count must cover workers used to post jobs.
Status events must be ordered, with an attachment for each detachment. A status can still be open.
Each detailed 2D upload must contain a distinct page call of the same size. Compact traces check
counts, bytes and time bounds where the calls could belong to more than one delivery.
In a profiled preview `atMs` is the snapshot's `endMs` on the page clock. This includes work
the renderer finished while the page awaited the snapshot. The page checks the request time
and clock origin independently. Unprofiled reads and previews that expose only the synchronous
`scene.jobs()` use the page time just before the read. Recorded work and the independent page
probes must fit by `atMs`.
The browser rounds the page and render worker clocks separately. The worker takes
a new snapshot after receiving the request, so its earliest possible end is the
page's request time. This leaves previous recordings and job and upload times
unchanged. The recorder rejects a snapshot that ends before the request. The saved
report contains the sample time and omits the request time.
Each web save must finish applying before the next save or the screenshot. Each saved image
must also follow the result application, submissions and first draws attributed to its window.
Keep the input JSON files with the comparison to inspect individual attempts and events.

In nine alternating pairs on Linux, Chromium 159.0.8154.6, Intel i7-8700T and Quadro P620
with ANGLE Vulkan on NVK, the tiled fixture used a 1280 × 800 viewport and 631 × 756 canvas.
Every opening had the same PNG hash. The medians were as follows.

| Opening measurement | Upload probe only | With job events | Median paired change |
| --- | ---: | ---: | ---: |
| Page clock through opening sample | 3,722 ms | 3,887 ms | +130.3 ms |
| First worker reply through final status detach | 87.9 ms | 103.2 ms | +19.5 ms |

The opening sample includes the screenshot and driver round trips. Six instrumented runs
were slower on that measure and three faster. The job accounted for 5,592,404 bytes in
12 calls. The page probe counted 5,592,592 bytes off and 5,592,564 on, a difference of
seven unrelated one-pixel uploads. Treat these as measurements of this run and machine.
Repeat the pairs on the target host before drawing conclusions about a change.
