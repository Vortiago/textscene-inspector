# Measure texture uploads while a preview opens

Add `--jobs` to trace individual procedural builds through their first rendered frame.
Add `--job-events` as well for each attributed 2D or 3D upload. See
[Trace a procedural texture to its first frame](jobs.md) for the schema, mixed workloads,
live edits on web and desktop, and a measured off/on comparison.

From the repository root run a fresh browser preview of the scene. For example, compare
the opening panorama with a procedural image large enough for row bands.

```sh
pnpm perf:record unit-sky-panorama.tscn --uploads --out /tmp/sky.json
pnpm perf:record unit-noisetexture2d-tiled.tscn --uploads --out /tmp/noise.json
```

The probe starts before navigation and stops after the opening screenshot. It observes the
WebGL 2 contexts of the page and of the render worker that draws the view, including separate
contexts used to read image pixels. Add `--render-thread page` to draw the view on the page's
thread instead. The report then names that thread, and `perf:compare` accepts only a pair that
drew on the same one.
The steady frame and heap measurements run with this probe off.

Print the large submissions in order. Look for rows of the same texture and level whose
`y` offsets cover the whole image. A later full upload can undo the benefit of tiling.

```sh
node --input-type=module -e '
  import { readFileSync } from "node:fs"
  const report = JSON.parse(readFileSync(process.argv[1], "utf8"))
  const rows = report.uploads.filter(row => row.width >= 1024)
  console.table(rows, ["thread","context","texture","method","source","level","y","width","height","bytes","ms"])
' /tmp/noise.json
```

- `thread` is `page` or a numbered worker, such as `worker 1`.
- `context` and `texture` are local IDs in order of first binding on their thread. No two
  threads share an ID. A texture keeps its ID
  across texture units and cube faces. A null texture means there was no observed binding.
  `target`, `format` and `type` are WebGL enum numbers.
- `source` distinguishes an image source, an array view and a pixel unpack buffer offset.
  `bytes` counts the uncompressed width × height × bytes per pixel, including packed
  pixel formats. It excludes alignment padding, skips and unused portions of the source.
  `knownBytes` sums the known payloads. `largestBytes` is the largest of these.
  `unknownCalls` counts submissions whose size could not be computed.
- `atMs` is the start on the page's performance clock, for a worker's call too. `ms` is time
  spent inside the WebGL call on its thread. It can include image conversion or waiting on the GPU.
  The probe adds overhead and does not time GPU completion.
- The probe counts calls to `texImage2D` and `texSubImage2D` that return with a non-null
  source. It leaves GL error flags alone. The payload excludes storage reservations,
  compressed and 3D calls, GPU copies and generated mip levels.

Compare the fixture, browser, device, viewport, canvas and opening PNG hash before
comparing calls across builds. Use `pnpm ref:diff <fixture.tscn> --views` for the Godot
and fresh-camera checks. For transfers during a live shader edit use the
[GPU recording](README.md#keep-a-frame-recording).

## Check which texture jobs reached a worker

Record the runtime tile atlas and a large noise field. Inspect the two reports separately.

```sh
pnpm perf:record unit-canvas-shader-tile-runtime-atlas.tscn --uploads --out /tmp/atlas.json
pnpm perf:record unit-noisetexture2d-4096-seamless.tscn --uploads --out /tmp/field.json
node --input-type=module -e '
  import { readFileSync } from "node:fs"
  for (const path of process.argv.slice(1)) {
    const { textureWork } = JSON.parse(readFileSync(path, "utf8"))
    const { workers, replies, replyTimes, jobs } = textureWork
    console.log(path, { workers, replies, replyTimes })
    console.table(jobs)
  }
' /tmp/atlas.json /tmp/field.json
```

`textureWork.workers` counts the workers that the drawing thread started. A render worker that starts no
job worker shares no count, so `workers` is then 1, for the render worker itself. `textureWork.jobs` has one row
each for `noise-texture-2d`, `noise-texture-3d` and `padded-atlas`. The probe matches
each reply to a request by worker and ID. It retains no input or pixel data.

- `sent` counts calls to `postMessage` that returned successfully.
- `sendFailures` counts calls that threw. The runner can still build that image in-thread.
- `replies` counts successful builds returned by the worker.
- `errorReplies` counts replies in which the worker reported a job error.

A single successful atlas build gives `sent = 1` and `replies = 1` in the `padded-atlas` row.
A failed send gives `sendFailures = 1` and zero in the other three columns. A cancelled job
can have a send without a reply. A small first build can have no worker traffic at all.
For example, `unit-fog-volume-density-noise-tres.tscn` uses a 32³ noise field. A 64³
field exceeds the 65,536-texel threshold for building a first image in-thread (ADR-0104).

`textureWork.replies` sums successful replies across all three rows. Only these replies
add a page timestamp in milliseconds to `textureWork.replyTimes`. To exercise all three
kinds alongside failed sends and error replies, run
`pnpm test:unit scripts/e2e/textureWorkProbe.worker.test.mjs`.

## Compare two versions

Alternate the two builds on the same machine and GPU. Save a report for each run.
Supply the control first in each pair, regardless of which build ran first.

```sh
pnpm perf:compare before1.json after1.json before2.json after2.json --out /tmp/uploads.json
```

The comparison checks the preview settings, image hash and byte totals. An unpriced
call makes the payload comparison incomplete, so the command rejects it. It reports
medians for the number, total time and longest duration of the WebGL calls, the total
known bytes and the largest payload. The raw samples remain in `series`.

The page's thread records its long tasks from navigation through the opening capture in
`textureWork.longTasks`. The comparison gives their count, total time and worst
duration separately. A long task can include setup, parsing, image processing,
shader compilation or screenshot work. A call of a worker holds up no task of the page. In a
recording with `--render-thread page`, use the task's start and duration with each
submission's `atMs` to check which calls ran during it. A smaller peak upload can
span more frames, even when it leaves the editor responsive between bands.

When every run has a successful reply and a complete texture work window, the comparison
also gives the time from the first success to the last status removal (`afterReplyMs`).
The probes must observe the same job kinds. Older reports without `textureWork.jobs`
timed only 2D noise. Mixing them with current reports omits the window metrics while
preserving upload and whole-page long-task comparisons.
`longTasksAfterReply` and `longestTaskAfterReplyMs` use the same rule as the web gate.
They include the task that receives the first reply if it ends after the reply. A gap
between two texture jobs is still part of that window.

Check what ran after the status cleared too. The first draw can bind a different
view of a texture, so the same pixels can reach WebGL again after the last detach.

- `afterStatusBytes` counts all payloads whose calls started at or after the final detach.
- `lastUploadAfterReplyMs` measures from the first worker reply to the last recorded
  upload's return, or zero if all calls finished before the reply.
- `longestTaskAfterStatusMs` is the longest task over the gate's 50 ms threshold
  starting at or after the final detach, or zero when none qualifies.

These totals include unrelated uploads and tasks through the settled capture.
Use the per-call context, texture ID and dimensions to identify repeated submissions.
The timing ends at the WebGL call's return. The GPU can still be drawing.

## Find what ran during a long task

Add `--cpu` to sample the page's main thread during loading. With `--render-thread page` the
samples hold the drawing too. Sampling adds profiling overhead.
Use ordinary `--uploads` recordings to check timings. The comparison requires the same
sampling setting on both sides.

```sh
pnpm perf:record unit-noisetexture2d-4096-seamless.tscn --uploads --cpu --render-thread page \
  --out /tmp/work.json
node --input-type=module -e '
  import { readFileSync } from "node:fs"
  const { textureWork } = JSON.parse(readFileSync(process.argv[1], "utf8"))
  for (const task of textureWork.longTasks) {
    console.log(task.startTime, task.duration, task.cpu.samples)
    console.table(task.cpu.sites.sort((a,b) => b.total - a.total).slice(0,16))
  }
' /tmp/work.json
```

The report gives the requested interval in microseconds (`cpuIntervalUs`) and the recorded
range in page milliseconds (`textureWork.cpuWindow`). Chromium may switch processes at
navigation. Early tasks can fall outside that range. A task with zero samples has no CPU
attribution. Each site's `self` counts samples at that frame and `total` counts samples with
that frame anywhere on the stack, once per sample. Parent and child totals overlap.
These counts do not measure time on workers or the GPU.
