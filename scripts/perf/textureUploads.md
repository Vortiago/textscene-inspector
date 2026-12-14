# Measure texture uploads while a preview opens

From the repository root run a fresh browser preview of the scene. For example, compare
the opening panorama with a procedural image large enough for row bands.

```sh
pnpm perf:record unit-sky-panorama.tscn --uploads --out /tmp/sky.json
pnpm perf:record unit-noisetexture2d-tiled.tscn --uploads --out /tmp/noise.json
```

The probe starts before navigation and stops after the opening screenshot. It observes
WebGL 2 contexts on the page, including separate contexts used to read image pixels.
The steady frame and heap measurements run with this probe off.

Print the large submissions in order. Look for rows of the same texture and level whose
`y` offsets cover the whole image. A later full upload can undo the benefit of tiling.

```sh
node --input-type=module -e '
  import { readFileSync } from "node:fs"
  const report = JSON.parse(readFileSync(process.argv[1], "utf8"))
  const rows = report.uploads.filter(row => row.width >= 1024)
  console.table(rows, ["context","texture","method","source","level","y","width","height","bytes","ms"])
' /tmp/noise.json
```

- `context` and `texture` are local IDs in order of first binding. A texture keeps its ID
  across texture units and cube faces. A null texture means there was no observed binding.
  `target`, `format` and `type` are WebGL enum numbers.
- `source` distinguishes an image source, an array view and a pixel unpack buffer offset.
  `bytes` counts the uncompressed width × height × bytes per pixel, including packed
  pixel formats. It excludes alignment padding, skips and unused portions of the source.
  `knownBytes` sums the known payloads. `largestBytes` is the largest of these.
  `unknownCalls` counts submissions whose size could not be computed.
- `atMs` is the start on the page's performance clock. `ms` is time spent inside the
  WebGL call on the main thread. It can include image conversion or waiting on the GPU.
  The probe adds overhead and does not time GPU completion.
- The probe counts calls to `texImage2D` and `texSubImage2D` that return with a non-null
  source. It leaves GL error flags alone. The payload excludes storage reservations,
  compressed and 3D calls, GPU copies and generated mip levels.

Compare the fixture, browser, device, viewport, canvas and opening PNG hash before
comparing calls across builds. Use `pnpm ref:diff <fixture.tscn> --views` for the Godot
and fresh-camera checks. For transfers during a live shader edit use the
[GPU recording](README.md#keep-a-frame-recording).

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

The same page records long tasks from navigation through the opening capture in
`textureWork.longTasks`. The comparison gives their count, total time and worst
duration separately. A long task can include setup, parsing, image processing,
shader compilation or screenshot work. Use its start and duration with each
submission's `atMs` to check which calls ran during it. A smaller peak upload can
span more frames, even when it leaves the editor responsive between bands.
