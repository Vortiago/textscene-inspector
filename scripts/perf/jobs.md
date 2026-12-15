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

The separate [upload probe](textureUploads.md) still measures the whole page's 2D uploads and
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
pnpm perf:edits "$run/mixed/plan.json" --host web --jobs --job-events --out "$run/web-mixed"
pnpm perf:edits "$run/mixed/plan.json" --host vscode --jobs --job-events --out "$run/editor-mixed"
pnpm perf:edits "$run/volume/plan.json" --host web --jobs --out "$run/web-volume"
pnpm perf:edits "$run/volume/plan.json" --host vscode --jobs --out "$run/editor-volume"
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

With `--jobs`, each sample's `submissions` lists the additional calls, bytes, CPU time and
last submission end for each job and delivery active in that window. With `--job-events`
the comparison uses individual calls from the full trace instead. Older recordings without
either detail are comparable when each delivery's calls fit in one window.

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

## Read the same records in code

In the browser console or the VS Code preview's webview console, run
`await textscene.scene.recordJobs()`, make edits, then read `textscene.scene.jobs(true)`.
The argument requests individual upload events. Each call returns a detached snapshot.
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

All times are milliseconds. Marks use the page performance clock with `timeOrigin` identifying
that clock. `startMs` and `endMs` bound a snapshot. A null timing means no measurement was
available. A measured interval can round to zero.

| Record | How to read it |
| --- | --- |
| `jobs[]` | A logical build has an `id`, `kind`, `outcome` and one or more deliveries. A cache hit starts no job. Views sharing a build keep one job and separate deliveries. |
| Queue | `queuedMs` is entry and `queueDepth` counts work ahead including a running job. `queueMs` ends at the first attempt or cancellation. A pre-dispatch cancellation has no attempts. |
| `attempts[]` | Each worker, in-thread fallback or synchronous first build has its own path, worker count, start, end and outcome. A failed worker start, send or worker error can lead to another attempt for this same job. |
| Startup | `startupMs` covers worker acquisition up to posting or the in-thread wait up to execution, including lazy loading. A worker can still be loading its script after posting. |
| Execution | `executionMs` measures the job function on the executing thread. `executionStartMs` aligns its time origin with the page. `residualMs` is the post-to-reply round trip less measured work. It can include startup, copying, scheduling and message delivery. Independent clock rounding can give a small negative residual. |
| Data size | `inputBytes` and `outputBytes` count binary backing stores, including the whole store behind a subarray. Attempts split copied and transferred bytes by direction. Metadata is excluded. In-thread work moves no message buffers. |
| Application | `endedMs` marks result arrival or local completion. `applyStartMs` and `appliedMs` bracket wrapping the result in a texture. `jobApplicationMs` includes waiting after arrival. |
| `deliveries[]` | `index` identifies a request within the job. `view`, `revision` and `requestedMs` give its origin. `deliveredMs` marks receipt. `staleMs` marks the last holder leaving before a draw, even partway through upload. A later request for the cached result gets a new index and start time, even at the same revision. `staleReplies` counts discarded replies for a previously sent job. |
| Upload | Image and mip backing buffers identify WebGL submissions for this view. `firstUploadMs`, `lastUploadMs`, `uploads`, `uploadBytes` and `uploadCpuMs` cover calls to submit those texels. If more calls follow the first frame, `lastUploadAtFrameMs` preserves the last submission end known at that frame. Optional `uploads[]` entries give the job, delivery index, view, revision, start, bytes and CPU duration of each call. |
| Frame | `firstFrame`, `frameRevision` and `frameMs` come from the first reported view frame whose draw bound the result. A held or blank frame gives no credit. Neither a WebGL call returning nor a reported draw measures GPU completion or display presentation. |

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

If one recording scene stops waiting before another scene receives the result, the original
recording can still follow a cached return without adding a second build.

`summary.peak` is the highest number of overlapping **measured** executions.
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

```sh
pnpm perf:record unit-noisetexture2d-tiled.tscn --uploads --out "$run/off.json"
pnpm perf:record unit-noisetexture2d-tiled.tscn --uploads --jobs --job-events --out "$run/on.json"
pnpm perf:compare "$run/off.json" "$run/on.json" --out "$run/overhead.json"
pnpm perf:edits "$run/mixed/plan.json" --host web --out "$run/web-control"
pnpm perf:compare "$run/web-control/edits.json" "$run/web-mixed/edits.json"
```

`perf:compare` keeps raw series, per-side medians and paired differences. It checks the host,
browser, CPU, GPU, build consistency, workload digest, dimensions and image hashes. It also
checks complete samples, delivery ownership, stage order, per-save job IDs and summary totals.
For a cold opening, each successful worker reply must fall between its post and receipt, in receipt order.
The page probe can include unrelated workers. Its worker count must cover workers used to post jobs.
Status events must be ordered, with an attachment for each detachment. A status can still be open.
Each detailed 2D upload must contain a distinct page call of the same size. Compact traces check
counts, bytes and time bounds where the calls could belong to more than one delivery.
The page reads `atMs` just before copying the trace. Recorded work and the independent page
probes must fit by that time. The snapshot's `endMs` can be slightly later.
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
