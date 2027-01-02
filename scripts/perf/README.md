# Measuring spatial lighting

Run these commands from the workspace root. The CPU and WebGL reports answer different questions.
Both print a JSON report. Add `--out <file.json>` anywhere to save it separately from build output.

## Compare CPU work across checkouts

```sh
pnpm perf:lights --out /tmp/lights-before.json --source ../original
pnpm perf:lights --out /tmp/lights-after.json
```

Install dependencies in both checkouts and use the same Node version. Run the commands on the
same idle machine. The current script drives the sources from the selected checkout so the
scenario stays the same. Repeat the pair in reverse order to spot load or warm-up effects.

The report records the CPU, Node version, three.js revision, source directory, resolution,
light and surface counts, warm-up and sample counts. The script loads cameras, vectors and
lights through the same source loader as the renderer in the selected checkout.
It measures light pairing for plain and mixed lights,
cluster updates on an unchanged view, energy edits, camera movement, scene uniform binding and
shadow retention. The camera rows move and zoom one camera, resize the viewport at a fixed aspect ratio and
change one ambient component between samples. They then bind 256
surfaces. Each method runs once with that camera and once with two cameras.
The scene uniform rows write the Forward+ scene table alone. The Forward+ and Compatibility
program rows run the full binding path on the same lit spatial shader. The table and
Compatibility rows alternate cameras on every draw. Forward+ draws 128 surfaces in each
viewport to measure the cluster change once per view.
Compare each row to itself across checkouts. `cameraSha256` covers the
projection, view, both inverse matrices, per-view projection lists and the main camera's
inverse view when bound. It also covers viewport size, screen pixel size and ambient colour with energy.
In the alternating case the last draw changes cameras each sample. Both views
contribute to the digest.

The **bind Compatibility scene per surface** and **bind Forward+ scene per surface**
rows use one program per rendering method for all surfaces. The benchmark
calls `writeSpatialBindings` outside a draw hook. To measure how draws
share a pass, see
[Check scene reads for translated shaders](#check-scene-reads-for-translated-shaders).

Three rows call `writeSpatialBindings` directly for 256 surfaces across eight lit materials.
The camera sees 32 omni and 32 spot lights.

- **bind unchanged Compatibility lights** reuses the light list and the box of each object.
- **bind moving objects to Compatibility lights** passes one box to every draw.
  It changes the bounds in place as the preview does. The first two rows should have the same `packedSha256` value.
- **bind edited Compatibility lights** changes the energy of one omni light and one spot
  light per batch. It supplies a new list so versions that compare list identities detect the edits.

The checksum covers both light counts for each draw.
Outside the timer, `packedSha256` covers both light blocks and the counts and active indices
of each material's last draw. The draw order rotates so all 256 surfaces contribute in 32 batches.

Use `--warmup 160` on both CPU runs to replay two full 80-step cycles before timing. The
default is 20 steps. Inspect `ms` in order to see whether an early change in runtime speed
still affects the sample. Allocation sampling uses the same warmup. `perf:compare` requires
matching warmup counts.

The host row resolves the getter and setter of 256 properties per sample. It rotates through
two camera controls, two light settings and two user-defined instance parameters. It measures
the method lookup before a read or write. Use the WebGL run below for the resulting redraw.

The first two packing rows compare one changed scalar beside 64 light rows with changing every
component of every row. Each sample packs 256 draws. The checksum combines the scalar and one
component from a rotating row on each draw. `packedSha256` covers the entire block after the
final draw of every sample. The hashes run outside the timer. These CPU timings exclude WebGL
uploads.

The mixed row packs eight values of each of eight types, including padded matrices, colours,
vectors, flags and layer masks. Draws change a translation, tint, offset, flag and strength
in place. Some strengths become absent. This exercises reused objects and missing values
beside unchanged fields. Compare `packedSha256` for all three rows.

A checkout that prepares light pairs once per render gets a separate row.
That path must agree with the direct call for every surface.

Compare the checksums and final row hashes before comparing the median and p90 times.

The first cluster rows hold 4 omni and 4 spot lights, then 32 of each. Each pair keeps
the camera still and then pans it. These run before the dense rows because the shared
frame texture keeps its largest allocation. The timer includes preparing the view, packing
the light and cluster rows and updating the CPU texture.

The checksum samples the centre tile's omni mask at the first light's depth.
Outside the timer, the script hashes the texture's omni, spot, decal and probe masks
for every tile and depth slice on each draw. It stores the result in `clusterMasksSha256`.
For a checkout that uses full lists, the script
clips each tile mask to its slice range so `perf:compare` checks the same ordered indices.

`activeClusterBytes` is the peak active word count in bytes. `heldFrameRowsBytes` is the
final size of the whole texture including the light rows and padding. `frameRowWrites`
counts the texture version increments across all regions after warmup. Use the WebGL run
to measure actual uploads.

The `move and resize lights` row rotates 64 lights and moves some through the camera plane
while varying their ranges and spot angles. The `zoom and switch projection` row replaces
eight of those lights with area lights so the cluster sees boxes, cones and spheres together.
It changes zoom and view offset each draw, switching between perspective and orthographic
every ten draws. `clusterSha256` covers every tile mask and depth slice
in order after each measured draw, outside the timer. `perf:compare` checks this digest
as well as the final texture, so even a stale tile that recovers by the last sample fails.
Record both checkouts with the same script using `--source`.
Each row keeps the samples in order (`ms`), the longest step (`maxMs`) and their sum (`totalMs`).
The two viewport rows alternate between 1920 × 1080 and 1280 × 720, first with mixed
lights and then with no local elements. `replacedClusterBytes` sums the size of each new
backing buffer when it replaces the previous one. A different view of the same storage
contributes zero. The digest still reads the full active word range. This measures one
source of allocation. The times cover the individual CPU operations and cannot predict FPS.

Use `--allocations` on both sides to sample temporary objects as well. The CPU workloads
run again after timing, with fresh input state and the same warmup and step order.
Each batch checksum must match its timed run. The sampler includes garbage collected
during the run and excludes the output hashes. `bytesPerBatch` estimates JavaScript
heap allocation. A zero at one site means V8 sampled nothing there.

```sh
pnpm perf:lights --allocations --source ../original --out /tmp/heap-before.json
pnpm perf:lights --allocations --out /tmp/heap-after.json
pnpm perf:compare /tmp/heap-before.json /tmp/heap-after.json
```

## Directional shadow casters

```sh
pnpm perf:lights --shadows --source ../original --out /tmp/shadows-before.json
pnpm perf:lights --shadows --out /tmp/shadows-after.json
pnpm perf:lights --shadows --godot --out /tmp/shadows-engine.json
pnpm perf:lights --shadows --godot --each-caster --out /tmp/shadows-individual.json
pnpm perf:lights --shadows --godot --webgl --out /tmp/shadows-webgl.json
pnpm perf:lights --shadows --godot --webgl --host-gpu --frames 60 --out /tmp/shadows-host.json
```

One sun lights 1,024 boxes. Each sample changes the view, light direction and one box.
The four views cover a perspective camera, a soft sun, an orthogonal camera and an
offset frustum. Each row measures one, two or four splits. The timer covers pose changes,
the scene light list, the fits and the four walks through the meshes that test the
shadow frusta. It excludes WebGL and the engine reference run.

`shadowObjects` counts accepted mesh and split pairs in each view. A surface in two splits
counts twice. `casterSha256` covers the split mask for every mesh in every measured frame.
The comparison tool rejects a change of those masks, even if the total stays the same.

`--godot` writes the same transforms and lens to temporary scenes and renders each one
through the real reference harness. This needs the tools used by `pnpm test:godot-ref`.
The report retains Godot's counters per view and the difference in shadow objects
(preview minus engine). Godot can batch many objects into one draw. The command fails
on different counts after writing the report. Use `ref:diff --views` for live camera
changes and resizes in an existing scene.

Add `--each-caster` to catch two meshes trading places with the same total. For each
view the engine first draws the whole scene, then enables one caster at a time. This
extra pass uses the host Vulkan driver and draws over 24,000 frames. The report records
the adapter, the engine count for each box as a digit in `casters.counts`, and every
mismatch by zero-based box index in `casters.differences`. Each digit counts how many
splits drew that box. Godot's viewport counter does not identify which splits they were.
The individual sum must match the full scene on the reference driver. The command fails
if any box differs, even if totals agree.

With `--webgl`, the browser loads the exact generated project and scene that Godot
renders, each through its Camera3D. Each of the twelve views gets its own browser
context. No files are added to the catalog. Run this command in the checkout to
measure, as `--source` selects only the implementation of the CPU test.

Each `reference` entry also has a `webgl` row. It includes the scene and PNG
hashes, the settled frame recording, and two separate comparisons. `gap` subtracts
Godot's shadow objects from the preview's submitted surfaces, counted once per split.
A nonzero object gap fails the command. `drawGap` compares caster draws with
`renderer.viewport.shadow.drawCalls`. Large runs can need extra draws to stay within
WebGL's uniform block size. Inspect `pixels.meanChannelError`, `pixels.maxChannelDelta`
and `pixels.over` for the count and bounds of pixels more than 2/255 from Godot on
any channel. Equal draw counts alone cannot establish pixel parity. Compare images
on the same backend and check the scene hashes before comparing runs.

The default captures use software Vulkan. `--host-gpu` requests host Vulkan on
both sides and adds Godot's `gpuTime` alongside the WebGL recording. Check
`renderer.adapter` and `webgl.recording.device.gpu` for the drivers actually used.
`--frames` sets the sample count, eight by default. Use longer windows and alternate
checkout order on an idle machine for timing comparisons. The timings of the WebGL
shadow pass are under `webgl.recording.timings.steps`.

### Repeating shadow casters

Generate two scenes in a fresh directory under `scenes/demos/3d` in each checkout.
Use the same pinned demos as the preview build. The first 64 rooms keep the demo's
camera, LODs, resources and occlusion. The sun lights the scene and sky because
the original sky-only sun casts no shadows. The control has bars with distinct
tessellations so that no two casters can repeat.

```sh
node scripts/perf/shadowScenes.mjs scenes/demos/3d/perf_shadow_runs
pnpm --filter @textscene/web-previewer build
pnpm ref:godot scenes/demos/3d/perf_shadow_runs/node_3d.tscn --width 955 --height 756 --gpu-time 90 --report /tmp/godot.json --out /tmp/godot.png
pnpm ref:ours demos/3d/perf_shadow_runs/node_3d.tscn --canvas 955x756 --gpu-time 90 --report /tmp/ours.json --opening /tmp/ours.png
pnpm perf:record demos/3d/perf_shadow_runs/node_3d.tscn --viewport 1600x900 --pixel-ratio 1 --angle vulkan --frames 120 --cpu --cpu-frames --out /tmp/rooms-1.json
```

Compare `renderer.viewport.shadow` with `recording.timings.shadowObjectsPerFrame`
and `shadowDrawCallsPerFrame`. Add `--scene-camera` to both reference commands to
use the demo camera. `shadowRecordUploadsPerFrame` counts writes for all views of
a shadow pass together. `shadowRecordBytesPerFrame` includes the alignment between
draws. An unchanged buffer can stay on the GPU even though the sun redraws its atlas.

Repeat `perf:record` on `unique.tscn` for the control. For timings, alternate the
two builds for at least five pairs. Pass the reports in before/after pairs to
`pnpm perf:compare --steps` and read the median CPU time on the Shadows row.
For camera motion, repeat with `--gesture orbit-3d-sweep` on both builds.
This turns through 96 pixels of pointer travel and back. A one-pixel pan can
leave the same snapped shadow camera and the same runs in place.

### Comparing shadow maps

Use the same viewport and camera in both builds. Keep this capture separate from
timings. It copies the depth attachment of each active atlas into a single-channel
float texture and reads it back. The floats preserve the D16 steps in Godot's
reversed Z. A retained positional map is included even if it skipped drawing.
Each `stages.json` names the raw binary, checksum, dimensions and a PNG for viewing.
Compare the raw bytes. The PNG scales the largest depth to white.

```sh
pnpm ref:ours demos/3d/perf_shadow_runs/cube.tscn --canvas 955x756 --shadow-maps /tmp/cube-before
pnpm ref:ours unit-spatial-shader-lit-sun-shadow.tscn --set 'Bar2:position=Vector3(-0.34,1.1,0.1)' --shadow-maps /tmp/moved
```

The generator also writes `scissor.tscn` (alpha scissor), `vertex.tscn` (displaced
by each model transform), `spot.tscn`, `area.tscn`, `cube.tscn` and `halves.tscn`.
Both omni modes mix a translated caster with a plain one. Use Godot 4.7 for area
lights. Run `pnpm ref:diff scenes/demos/3d/perf_shadow_runs/scissor.tscn --keep`
to compare the final shaded pixels with Godot as well.

In the web preview, `const end = await textscene.effectStages('shadows')`
starts a capture on the page and render workers. Let the views render and call
`await end()` to release the reader and get the maps. With no argument the same
API reads just the ordinary effect stages.

### Replaying caster edits

Generate the shadow scenes above. Keep the preview open to move a caster, disable
its shadow, remove another member and swap the displacement shader for alpha
scissor. Each save must change the image and agree with a fresh open.

```sh
work=$(mktemp -d)
source_dir=scenes/demos/3d/perf_shadow_runs
mkdir "$work/project"
printf 'config_version=5\n[application]\nrun/main_scene="res://bars.tscn"\n' > "$work/project/project.godot"
cp "$source_dir/vertex.tscn" "$work/project/bars.tscn"
sed 's/-0.64, 0.6, 0)/-0.64, 0.3, 0.4)/' "$work/project/bars.tscn" > "$work/move.tscn"
sed '/^\[node name="Bar2"/a cast_shadow = 0' "$work/move.tscn" > "$work/disable.tscn"
sed '/^\[node name="Bar7"/,/^$/d' "$work/disable.tscn" > "$work/remove.tscn"
cp "$source_dir/scissor.tscn" "$work/scissor.tscn"
cat > "$work/plan.json" <<'JSON'
{
  "project": "project",
  "scene": "bars.tscn",
  "edits": [
    {"label": "move", "file": "bars.tscn", "from": "move.tscn"},
    {"label": "disable", "file": "bars.tscn", "from": "disable.tscn"},
    {"label": "remove", "file": "bars.tscn", "from": "remove.tscn"},
    {"label": "scissor", "file": "bars.tscn", "from": "scissor.tscn"},
    {"label": "restore", "file": "bars.tscn", "from": "project/bars.tscn"}
  ]
}
JSON
pnpm --filter textscene-inspector build
pnpm perf:edits "$work/plan.json" --host web --out "$work/web"
pnpm perf:edits "$work/plan.json" --host vscode --out "$work/vscode"
```

## Compare CPU reports

For browser heap samples, see [Compare several builds](allocations.md#compare-several-builds).
For individual WebGL transfers during opening, see [Measure texture uploads](textureUploads.md).
To follow one build from its request to the first frame that samples it, see
[Trace a procedural texture](jobs.md). It includes mixed and 3D replays for web and desktop.
[Compare worker widths](jobs.md#compare-worker-widths) with `pnpm perf:pool` for alternating
serial, two-worker, four-worker and automatic runs with memory and pixel checks.

Use the same version of the benchmark for both checkouts. Supply each pair in before, after
order even if you ran it in reverse. Use an odd number of pairs to get one middle run.

```sh
pnpm perf:compare /tmp/lights-before.json /tmp/lights-after.json
pnpm perf:compare before1.json after1.json before2.json after2.json before3.json after3.json --out result.json
```

The command accepts CPU reports from `perf:lights`, `perf:canvas`, [`perf:shaders`](shaders.md) or
[`perf:templates`](templates.md), and the compute reports of `perf:compute`
([compute.md](../../apps/textscene-three-godot-shaders/guide/compute.md#cost)). It checks the Node version, CPU, workload, sample counts,
case names, checksums and output hashes across the runs. Compare profiled runs separately.
If the set of cases changed, repeat the runs with the same cases on both sides.

Each row compares the median of a statistic across runs. For example, `maxMs` compares the
median of each side's slowest batches. The median uses the lower middle value for an even
count. A positive percentage means the time increased. A zero control has no percentage.
For multiple pairs the table also shows how often the value was lower, equal or higher
within each pair. `medianDelta` is the median of after minus before in the original units.
For example, two faster runs and one slower one show `2/0/1`. A mixed result warrants
another run under similar load. The JSON keeps every value in input order and the
`paired` summary. Checksums cover the measured data. Use `ref:diff` against Godot for
the image comparison.

## Replay edits in the browser

```sh
pnpm perf:lights --out /tmp/light-edits.json --webgl
pnpm perf:lights --webgl unit-spatial-shader-omni-spot.tscn --set ProjectorSpot:light_energy=0.25
pnpm perf:lights --webgl unit-spatial-shader-instance-uniforms.tscn --set Warm:instance_shader_parameters/strength=0.84
pnpm perf:lights --webgl unit-canvas-shader-instance-uniforms.tscn --set Warm:instance_shader_parameters/strength=0.84
pnpm perf:lights --webgl unit-directional-shadow-splits.tscn --set Sun:directional_shadow_mode=0 --set-same-pixels Bar2:extra_cull_margin=1.0
pnpm ref:diff unit-spatial-shader-omni-spot.tscn --set ProjectorSpot:light_energy=0.25 --views --keep
```

The first command changes energy, spot angle, light size, cull mask and visibility in a single
preview. The second takes a catalog scene and one or more `--set path:property=value` arguments.
Use the same scene paths and Godot Variant text as `ref:diff`. For a nested fixture, pass its
path starting at `scenes/`. Keep the view stationary. For `--set` the pixels must change.
Use `--set-same-pixels` for inputs such as cull margins that can change the work while
leaving the image unchanged. This requires a different property value and identical pixels.
Each edit starts from the opening state. The runner reads the original property, profiles a
write and a restore separately, and requires an exact return to the opening pixels and property value.
Each edit row includes `readback.original` and `readback.value`, the host values before the edit
and after the recorded frames settle. The reads are outside the measured window. A Variant such as
a colour carries its type, Godot text and components. The idle row has `readback: null`.
The node and any `Resource("res://…")` are resolved before the recording. Uploads between frames
count from the request. The default sample covers eight frames, including the edit draw.
For slower work, use `--webgl --frames 32` and compare the upload totals. The screenshot waits
for the canvas to settle separately. An upload after the sample ends is outside the count.
The last command checks the edited scene against Godot. Repeat it for each edit separately.

The browser runner uses the parity harness and shares its port with `ref:diff`. Run them in
sequence. A report includes the drawing device, canvas size, frame count per sample, draw calls
per frame, programs, texture upload calls and requested texels across the sample, changed pixels
and a PNG hash. The first sample records an idle view. Compare both the idle work and the edit.
A call count can stay the same while the amount transferred changes. A 3D upload includes its
depth. Null storage allocation adds a call and zero texels. Formats and compression vary, so
texels alone do not determine bytes or GPU time.

The same recording counts writes to WebGL uniform buffers. `uniformBufferUploads` and
`uniformBufferBytes` total the calls and requested source bytes across the sample. A partial
write counts only the selected range of the source view. Binding a buffer, reserving space
without data or setting individual uniforms contributes zero. These counters measure requests
from the renderer. The driver can copy or transfer data differently.

The editor's Performance panel, `pnpm perf:record <fixture.tscn>` and `textscene.profile` report
these counts per frame while timing runs. `pnpm test:perf` checks work budgets.
`pnpm test:vscode:csp` exercises disk changes in the extension under its actual Content Security
Policy.

## Time saved edits in VS Code

```sh
pnpm test:vscode:csp
cp scripts/vscode/output/csp-gate/edits.json /tmp/edits-before.json
```

Run the same check on the next build and save the file under a new name. The driver changes
files on disk in a disposable project. Its report lists the mesh, scene, shader, instance
parameter, nested include and box visibility edits in order. The mesh sequence changes,
restores and repeats one saved material colour in the same preview. The box sequence changes
the custom bounds, cull margin, parent transform and top-level flag, then removes and restores
the mesh. Each save must match the pixels of a cold launch with the original box visible or
explicitly hidden. `pnpm test:godot-ref instanceCull` renders the same six saved scenes and
both controls in Godot Forward+ and checks which control matches each image exactly.
The individual launch reports and images sit beside the report. A later run replaces the files
in that folder.

Check `passed` first. Each save must deliver an update, change the image and reach a stable,
ready preview. The gate checks for those events without enforcing a latency threshold.
`freshDiffPixels` counts pixels that differ from a cold open of the saved files. It is
`null` when there was no comparison, including the missing include. The report records the
hashes of the extension host script and webview bundle, editor build, browser, Node version,
processor and canvas size. Each edit includes SHA-256 hashes of the canvas data URLs before
and after the change and of the bytes written. The contents hash is null for a removal.
Keep the machine, layout and background work the same across runs. Compare repeated runs
of the same edit.

```sh
pnpm perf:compare /tmp/edits-before.json /tmp/edits-after.json --out /tmp/compared-edits.json
```

Supply more before and after pairs in that order. The tool reports each bound separately,
computes medians across runs and keeps the individual numbers. The order of the edits,
environment, image sizes and hashes must agree. Both script hashes appear under `coverage`.
Keep one build for all control runs and one for all changed runs. The two builds can differ.
Overlapping bounds leave the direction of a small timing change uncertain.

The driver timestamps the webview messages directly. Waiting for the canvas pixels to settle
adds no polling delay to these intervals. Times are in milliseconds.

- `writeMs` measures the driver's synchronous file write or removal.
- `writeToMessage` starts just before that write and ends when the webview receives the first
  scene or dependency notification. It includes the watcher, host and message delivery.
- `messageToReadyMs` runs from that notification to the preview reporting a rendered view
  with its resources loaded. Another update or a pending signal invalidates an earlier ready
  time. `sceneUpdates` and `resourceUpdates` count the two kinds of notification.
- `writeToReady` covers the whole interval. For both intervals starting at the write, the
  driver reports `minMs` and `maxMs`. It marks the webview clock just before the write and
  bounds the gap by the round trip that set the mark. Missing signals leave the corresponding
  fields `null`.

Compare `resourceUpdates` to `updatedFiles` to spot repeated notifications for the same
dependency. From the first notification until the canvas settles, the driver counts
`resourceRequests` and the distinct `requestedFiles`. A request for a path already
invalidated during that edit also counts toward `changedFileRequests`. These are messages
to the extension. Paths stay in the webview. `updateSpanMs` is the time between the first
and last notification. `updatesWhileLoading` counts notifications for a file while the
webview still awaits at least one response for it.

### Replay your own saves

Use `--host web` for the browser or `--host vscode` for the default desktop run.
Add `--jobs` to trace procedural work, and optionally `--job-events` for each WebGL submission.
With recording on, use `--job-width 1`, `2`, `4` or `auto` to request a worker limit.
Add `--render-thread page` to both sides of a comparison that records jobs.
The [job recording guide](jobs.md#replay-single-and-rapid-saves-in-both-hosts) explains how to
match a job to its edit when several saves share one scene revision.

Use `pnpm perf:edits` to try a scene and its dependencies outside the fixed CI set. Each
step writes an existing file in a temporary copy of a project. The same preview stays
open for all the saves. A separate launch then renders each cumulative state and must
match the saved frame pixel for pixel. Pick edits that visibly change a deterministic
scene. A running animation or a save that leaves the image unchanged can fail the check.

For example, from the repository root, change and restore a nested shader include.

```sh
pnpm --filter textscene-inspector build
run=$(mktemp -d)
cp -R scenes/fixtures/hot-reload-shader-include "$run/project"
sed 's/vec3(0.0, 0.0, 1.0)/vec3(1.0, 0.0, 0.0)/' \
  "$run/project/shaders/patterns/palette.gdshaderinc" > "$run/red.gdshaderinc"
cat > "$run/plan.json" <<'JSON'
{
  "project": "project",
  "scene": "hot-reload-shader-include.tscn",
  "edits": [
    {
      "label": "red",
      "file": "shaders/patterns/palette.gdshaderinc",
      "from": "red.gdshaderinc"
    },
    {
      "label": "restore",
      "file": "shaders/patterns/palette.gdshaderinc",
      "from": "project/shaders/patterns/palette.gdshaderinc"
    }
  ]
}
JSON
pnpm perf:edits "$run/plan.json" --out "$run/before"
```

Resolve `project` and each replacement `from` relative to the plan. Resolve `scene` and
the files receiving the writes relative to the project. Replacement files can be binary,
including PNGs. Choose a unique label for every edit. The driver copies regular files and
directories, skips `.git` and `.vscode`, and rejects symbolic links inside the project.
Choose a new output directory outside the project. The editor uses port 9520 and one
additional port per edit. Use `--port` to change the starting port.

Build the new revision, then run the same plan in the same shell.

```sh
pnpm --filter textscene-inspector build
pnpm perf:edits "$run/plan.json" --out "$run/after"
pnpm perf:compare "$run/before/edits.json" "$run/after/edits.json" --out "$run/comparison.json"
```

The report includes `replaySha256` for the initial project contents, scene path and ordered
file targets. The comparison also checks the edited bytes and canvas hashes. Each output
directory contains the live and fresh screenshots and the editor logs.

### Replay changes to mesh visibility

The VS Code end-to-end test (`pnpm test:vscode:csp`) exercises six scene saves, including
removing and restoring a mesh. Run `pnpm test:godot-ref instanceCull` to check the same
inputs in Godot. For a longer recording in either host, generate a ten-save plan from
`hot-reload-light-shader`. It moves a parent, sets `top_level`, changes the custom bounds
and margin, edits a shared mesh and shader, removes the child, then restores all three files.

```sh
pnpm --filter textscene-inspector build
run=$(mktemp -d)
node scripts/perf/cullPlan.mjs "$run/culling"
pnpm perf:edits "$run/culling/plan.json" --host web --out "$run/web"
pnpm perf:edits "$run/culling/plan.json" --host vscode --out "$run/vscode"
```

Each host checks its own live frames against fresh renders. Reuse this plan with
`perf:compare` to compare two builds of the same host. The comparison checks the GPU
and image hashes too. A correct change to an image still prevents a timing comparison.

### Replay changes to multisampled depth

The striped boxes write stencil. The transparent shader reads depth before the
final resolve. Depth of field needs the final depth texture.

The plan tests all four combinations of shader visibility and depth of field in one view.
It also changes the shader's filter and tint before restoring the scene.
Each save must match a fresh open on the same host.

```sh
pnpm --filter textscene-inspector build
run=$(mktemp -d)
file=perf-msaa-depth.tscn
mkdir "$run/project"
sed "s/unit-msaa-3d.tscn/$file/" scenes/fixtures/msaa-3d/project.godot > "$run/project/project.godot"
cp "scenes/fixtures/msaa-3d/$file" "$run/project/$file"
sed 's/dof_blur_far_enabled = true/dof_blur_far_enabled = false/' "$run/project/$file" > "$run/sharp.tscn"
sed 's/filter_nearest/filter_linear/; s/80.0/20.0/; s/0.35);/0.75);/' "$run/sharp.tscn" > "$run/filtered.tscn"
sed 's/dof_blur_far_enabled = false/dof_blur_far_enabled = true/' "$run/filtered.tscn" > "$run/blur.tscn"
awk '1; /^\[node name="ReadDepth"/ {print "visible = false"}' "$run/blur.tscn" > "$run/only-blur.tscn"
awk '1; /^\[node name="ReadDepth"/ {print "visible = false"}' "$run/sharp.tscn" > "$run/plain.tscn"
cat > "$run/plan.json" <<JSON
{"project":"project","scene":"$file","edits":[
  {"label":"sharp","file":"$file","from":"sharp.tscn"},
  {"label":"filtered","file":"$file","from":"filtered.tscn"},
  {"label":"blur","file":"$file","from":"blur.tscn"},
  {"label":"only-blur","file":"$file","from":"only-blur.tscn"},
  {"label":"plain","file":"$file","from":"plain.tscn"},
  {"label":"restore","file":"$file","from":"project/$file"}
]}
JSON
pnpm perf:edits "$run/plan.json" --host web --out "$run/web"
pnpm perf:edits "$run/plan.json" --host vscode --out "$run/vscode"
```

### Measure the depth and normal-roughness passes

Use the first 64 rooms of the mesh LOD demo. Keep its geometry, lights and camera. Enable
SSAO and disable occlusion culling so both builds submit the same rooms. Run this once in a
clean worktree for each build. The two copies have MSAA off and 4× MSAA.

```sh
pnpm vendor:demos
(
  set -eu
  demo=scenes/demos/3d/occlusion_culling_mesh_lod
  for mode in 0 2; do
    dir=scenes/demos/3d/perf_prepass_$mode
    mkdir "$dir"
    cp -R "$demo"/* "$dir"
    awk '
      /^\[/ { skip = /^\[node .* parent="Rooms"/ && ++rooms > 64 }
      /^fog_enabled = true/ { print "ssao_enabled = true" }
      !skip
      END { if (rooms != 1024) exit 1 }
    ' "$demo/node_3d.tscn" > "$dir/node_3d.tscn"
    sed -e "s|anti_aliasing/quality/msaa_3d=2|anti_aliasing/quality/msaa_3d=$mode|" \
      -e 's|occlusion_culling/use_occlusion_culling=true|occlusion_culling/use_occlusion_culling=false|' \
      "$demo/project.godot" > "$dir/project.godot"
  done
)
```

Pick a new output directory per run. Use the same canvas and camera on both builds and in Godot.

```sh
run=$(mktemp -d)
echo "$run"
for mode in 0 2; do
  file=demos/3d/perf_prepass_$mode/node_3d.tscn
  pnpm ref:ours "$file" --canvas 1152x648 --gpu-time 120 --report "$run/preview-$mode.json" \
    --opening "$run/opening-$mode.png"
  pnpm ref:godot "scenes/$file" --width 1152 --height 648 --gpu-time 120 --report "$run/godot-$mode.json"
done
```

Compare the two preview reports for each mode with `pnpm perf:compare --frame-only`. The step
lists differ when the depth draw goes away. Compare the combined draws and mean GPU time of
**Depth prepass** and **Normal-roughness prepass** with Godot's **Render Depth Pre-Pass**.

```sh
jq '.recording as $frame | $frame.timings.steps
  | map(select(.step == "Depth prepass" or .step == "Normal-roughness prepass"))
  | {draws: map(.drawCallsPerFrame) | add, cpuMs: map(.cpuMs) | add,
     gpuMs: map(.gpuMs) | add, targetBytes: $frame.resources.targetBytes}' "$run"/preview-*.json
```

Use `targetBytes` for total render target storage. It counts the shared depth texture once.
The two target rows both include the attachment. Adding those rows would double-count depth.

Without MSAA the shared draw counts under **Normal-roughness prepass** alone. With MSAA, WebGL 2
still draws the depth and each sample separately. Run `pnpm test:perf --scene ssao-normals`
to catch a second draw for a shader that reads the same result as SSAO.

To check frame delivery while the camera moves, use the same rooms with the worker enabled.

```sh
pnpm perf:record demos/3d/perf_prepass_0/node_3d.tscn --from unit-plane-mesh.tscn \
  --viewport 1600x900 --pixel-ratio 1 --angle vulkan --gesture pan-3d --frames 240 --cpu-frames --out "$run/pan.json"
```

Omit `--gesture pan-3d` for a still camera. Repeat both with `--render-thread page` for a
control. Alternate builds and compare `frameMs` as well as `cpuMs` and `gpuBusyShare`.
A frame can spend a whole refresh waiting for the next page or worker callback even when
drawing it costs less than one refresh.

### Replay changes to the depth prepass

The project starts with SSAO and a shader that reads normal and roughness. The replay removes
the shader read, turns off SSAO, restores the shader, changes the floor roughness and restores
the scene. Each saved frame must match a fresh open. Build the extension first.

```sh
pnpm --filter textscene-inspector build
run=$(mktemp -d)
node scripts/perf/prepassPlan.mjs "$run/prepass"
pnpm perf:edits "$run/prepass/plan.json" --host web --out "$run/web"
pnpm perf:edits "$run/prepass/plan.json" --host vscode --out "$run/vscode"
```

Run the same plan on both builds. Compare each host's pair of `edits.json` files with `pnpm perf:compare`.

For reflections and indirect light, move a box, change its colour and restore the original scene.
A stable image can still carry colour from before the save. These replays compare each image
with a separate fresh open, including the final restore.

```sh
for effect in ssr ssil; do
  node scripts/perf/prepassPlan.mjs "$run/$effect" "$effect"
  for host in web vscode; do
    pnpm perf:edits "$run/$effect/plan.json" --host "$host" --out "$run/$effect-$host"
  done
done
```

### Replay changes to proximity fade

The seven saves move a quad, show a shader that reads depth elsewhere and change its sample position.
They then hide the shader, change the billboard scale, turn off all three fades and restore the scene.
Each preview must match a fresh open after each save.

```sh
pnpm --filter textscene-inspector build
run=$(mktemp -d)
node scripts/perf/proximityPlan.mjs "$run/fade"
pnpm perf:edits "$run/fade/plan.json" --host web --out "$run/web"
pnpm perf:edits "$run/fade/plan.json" --host vscode --out "$run/vscode"
```

Use the same plan for both builds. Compare the two `edits.json` files for each host with `pnpm perf:compare`.

### Replay changes to scene lights

The light plan uses the same `light()` shader on a MultiMesh and a mesh on another
layer. It changes the number of suns from zero to eight, hides a sun and switches
its layer mask. It adds, hides and moves an omni light, replaces it with a spot
light and removes the spot light. It then crosses 32 omni lights in both directions
and hides the 33rd light before it restores the scene.

```sh
pnpm --filter textscene-inspector build
run=$(mktemp -d)
node scripts/perf/lightPlan.mjs "$run/lights"
pnpm perf:edits "$run/lights/plan.json" --host web --out "$run/web"
pnpm perf:edits "$run/lights/plan.json" --host vscode --out "$run/vscode"
```

The same command that writes `plan.json` writes `rounds.json`. This second plan
crosses the sun, positional light and cluster limits three times in one preview.
Each round restores the opening scene. Compare the first round with the next two
to see which edits take longer the first time.

```sh
pnpm perf:edits "$run/lights/rounds.json" --host web --out "$run/web-rounds"
pnpm perf:edits "$run/lights/rounds.json" --host vscode --out "$run/vscode-rounds"
```

In either preview console, `await textscene.devices()` returns one device per mounted
view, including views that render in a worker. It reads the GPU name, drawing buffer
size and quality settings without turning Performance on. The replay asks for the GPU
after the last timed save. A recording from an older render worker can lack this name.
Record both builds with device reporting before comparing their timings.
With `--jobs`, the replay uses `await textscene.sampleJobs()` to read a fresh trace
and the drawing thread's scene revision, even when the scene has stopped drawing
between edits. Both threads report times on the page's clock.

### Consecutive saves to the same file

Give a step a `before` array to write one or more intermediate versions without
waiting for the editor to settle. Each entry uses a replacement file relative
to the plan and optionally waits `waitMs` milliseconds after writing it. For
example, use this step in a plan to save three versions of one texture.

```json
{
  "label": "two quick changes and a resize",
  "file": "art/wall.png",
  "before": [{ "from": "yellow.png" }, { "from": "green.png", "waitMs": 40 }],
  "from": "large.png"
}
```

Choose a final image that differs from the previous step and all intermediate
versions. The preview may combine notifications. Only the settled result of the
last save must match a fresh launch. The replay hash includes the intermediate
bytes, their order and the requested delays.

`writeMs` sums the synchronous writes. The driver starts the usual intervals at
the first write and records the actual start offsets in `timing.writeOffsetsMs`.
`perf:compare` reports the elapsed time between the first and last starts as
`writeSpanMs` and subtracts it from the ready bounds for `lastWriteToReadyMinMs`
and `lastWriteToReadyMaxMs`. A zero lower bound means the gap can be smaller
than the uncertainty in the two clocks.

## Record the image comparison

```sh
pnpm ref:diff unit-spatial-shader-omni-spot.tscn --set ProjectorSpot:light_energy=0.25 --views --report /tmp/parity.json --table /tmp/parity.md
```

The JSON keeps the requested scenes, ordered edits and capture options. Each rendered
view records its canvas and camera, the browser version, Godot's actual renderer and
engine version, warnings and both frame sizes. Compare the `rgbaSha256` values for
the same view and dimensions across builds. These hash decoded RGBA pixels, so PNG
compression and metadata can differ. The separate `openingSha256` in a GPU recording
hashes the original PNG bytes. To inspect a mismatch between timed builds, add
`--opening start.png` to `pnpm ref:ours --gpu-time`. It saves the exact frame behind the
hash after timing has finished. The PNG comes from the timed device. Use `pnpm ref:diff`
for the comparison with Godot on the same rasterizer.

Run the same capture on both builds with a different report path for each.

```sh
pnpm ref:compare /tmp/before.json /tmp/after.json --out /tmp/comparison.json
```

Each view lists whether Godot and the preview changed independently. The deltas are
the second error minus the first. If the Godot pixels changed, the table shows `n/a`
and the JSON gives `delta: null`. Check the scene, its resources and the reference
settings on both builds. For a scene with sub-emitters, check `renderer.lpNumThreads`
for the [worker setting](../godot-ref/render-wait.md#particle-order-in-software). The command
checks capture settings, dimensions, renderers and cameras. It rejects failed captures
and stale live frames.

The `peak` field shows the first pixel with the largest channel difference, in
row order from the top left. `expected` holds Godot's RGBA and `actual` the preview's.
Equal frames have a null peak. Fresh-frame checks, size mismatches and failed captures
keep their own rows. Include `--keep` to inspect the images. Each scene opens a fresh
page in an isolated browser context, including when the sweep reuses the browser.

## Inspect frame copies and screen-space reflections

Capture the preview's intermediate render targets separately from timings. A readback waits
for the GPU. The same scene and camera can be used in each command.

```sh
pnpm ref:ours unit-environment-ssao-normals.tscn --canvas 319x237 --effect-stages /tmp/normals
pnpm ref:ours unit-environment-ssr.tscn --canvas 319x237 --effect-stages /tmp/reflections
pnpm ref:ours unit-spatial-shader-back-buffers.tscn --canvas 319x237 --effect-stages /tmp/copies
pnpm ref:ours unit-environment-ssil.tscn --canvas 319x237 --effect-stages /tmp/indirect
pnpm ref:ours unit-environment-ssr.tscn --canvas 319x237 --gpu-time 120 --report /tmp/ssr.json
node -p "require('/tmp/reflections/stages.json').map(s => [s.name, s.width, s.height, s.sha256])"
```

Use a fresh directory per run. Each stage capture records the last result for each
name, level and size during two frames after settling. It uses the comparison browser.
The timing command runs on the host GPU. Compare each with another run of the same
command on the same driver.

The targets come from TextScene. `normal-roughness` holds the packed RGBA8 texels shared by
SSAO, SSIL, SSR and shaders with `hint_normal_roughness_texture`. With MSAA this captures
the resolved texels before any sampler copies. SSAO and SSIL expose `screen-space depth`
in Godot's depth range before downsampling. `ssao` holds the final occlusion before lighting.
`ssil` holds the indirect light after the gather, blur and interleave passes. Compare it
with level 5 of `last frame`, the colour the next gather reads (`ssil.glsl:211`).
A spatial shader reading the screen or depth exposes
`screen copy` or `depth copy`. Screen captures read the stored mip levels. Reflections
and indirect lighting expose `last frame`, the colour saved for the next frame.
Reflections also expose the depth pyramid, trace, mip selection and any resolve.
Level numbers start at zero. Use `pnpm ref:diff` to compare the final image to Godot.

For a still SSIL view, the preview requests up to four more frames after the camera,
scene, storage or loading state changes. Each gather reads light from the preceding
frame. In `unit-environment-ssil` the first still image differed by up to 5/255 from
the same camera after two more frames. The bound allows additional bounces while
keeping a static view idle. Use `pnpm ref:diff unit-environment-ssil.tscn --views`
to compare camera and size changes with fresh opens. The web test for indirect
light also loses and restores the WebGL context in the page and the render worker.

For each entry in `stages.json`, compare the SHA-256 of the raw `.bin` file.
The file holds tightly packed top-first texels in the host byte order, with one
red channel or four RGBA channels. Earlier captures could include trailing zeroes
and padding on one-channel targets. Recapture both sides before comparing.
The PNG is an opaque preview. RGB keeps the stored colour space and clips to the
display range. A single channel appears in grayscale with its positive maximum
at white. The index gives the source value of white. Magenta marks non-finite
colour samples. The raw file keeps HDR and alpha.

## Time the first draw

```sh
TEXTSCENE_LOAD_TIMING=1 pnpm test:visual --scene platformer-game
TEXTSCENE_LOAD_TIMING=1 pnpm test:vscode:csp
TEXTSCENE_LOAD_TIMING=1 pnpm ci-like pnpm test:vscode:web-preview
```

The load log counts the first draw of each WebGL program, including draws on an
OffscreenCanvas. Lines marked `worker first draw` use the clock of the page or webview
frame that started the worker. Compare the end of a draw with the canvas insert and
the main thread's long tasks. The summary counts page and worker programs together.
Shader lengths help identify the expensive programs without logging their source.

In VS Code, the log shows each change of capture state on the same clock.
The summary gives the first time the webview reported `ready`. A cold shader
can keep the capture `pending` while the worker draws.

Both VS Code hosts allow 180 seconds from the start of the first capture check for a
`pending` draw. A failed read keeps the last reported state. Neither a failed read nor
another `pending` message restarts the clock. Until the webview reports a state for
the current document, the host uses the shorter limit. Edits and the check for two
identical frames also keep their shorter limits.

With timing on, a visual check reports the remaining statuses each time an
opening reaches a wait limit. A failed opening prints the last report even
with timing off. The report includes the following measurements.

- `idleMs` measures time since the worker made progress. The first empty
  queue after work and a new high in the program count both show progress.
- `fewestFrames` is the lowest positive estimate from
  `view.status().loading.framesToConverge` with an empty queue.
  `frameIdleMs` measures time since the estimate fell below its previous low.
  An unchanged count or a repeated sequence cannot restart this clock.
- `hasSettled` marks the first settled worker frame after progress.
  After that frame, the check extends the wait only if the worker canvas
  alone remains busy. A later frame cannot renew the wait.

The check stops after 180 seconds without progress. Program and queue
progress can keep it open for at most 360 seconds. If the frame count
falls to a new low above one, the check can wait another 180 seconds,
up to 540 seconds in total.

If the count falls to one before 540 seconds, the last frame gets the
full 180 seconds from that drop. For example, a drop to one at 470 seconds
gives the worker until 650 seconds. Another report of one frame cannot
renew the wait. The check stops by 720 seconds. All loading statuses must
clear before the check compares two frames.

The recorder reads back one pixel to wait for the GPU on each program's first draw.
That wait can include queued work. Leave the switch off when measuring FPS or save times.

## Keep a frame recording

```sh
pnpm ref:ours unit-spatial-shader-omni-spot.tscn --gpu-time 120 --report /tmp/preview.json
pnpm ref:godot scenes/fixtures/unit-spatial-shader-omni-spot.tscn --width 955 --height 756 --gpu-time 120 --report /tmp/engine.json
```

These commands time the same view on the host GPU. Match the canvas size and camera in both.
For a changed scene, give both commands the same `--set` arguments. Repeat each pair and keep
each report. Compare pixels separately with `pnpm ref:diff`.

The preview JSON includes the browser version, capture options and the full
`textscene.profile()` result. Compare `recording.timings.uniformBufferBytesPerFrame` and
`uniformBufferUploadsPerFrame` alongside the draw count, CPU time, GPU spread and step times.
If no GPU timer result arrives, the command still fails and the report retains the other
measurements. A missing GPU time is `null`.

Open **Submitted geometry per frame** in the Performance panel to see the triangles,
lines and points issued by each step. The counts come from three.js draw statistics
and include instances, repeated draws and internal passes. A full-screen copy can
cost one draw whether it submits millions of points or one triangle. The scene's
primitive count follows Godot's editor monitor and excludes internal passes.
The recording stores these as `trianglesPerFrame`, `linesPerFrame` and
`pointsPerFrame` on each entry of `recording.timings.steps`. The run report and
`pnpm perf:compare` include the same values. Compare two recordings with geometry
counts or two without them.

The work budgets in `scripts/perf/scenes.mjs` can list `pointSteps` where points
must stay within a measured limit. The comparison treats an absent limit as zero.
Run `pnpm test:perf --scene demo-3d-platformer` to check the depth copy and
`pnpm test:perf --scene ssil` to check the previous frame. A copy that goes
back to one point per pixel can still use a single draw.

The platformer budget also checks how many pixels WebGL copies.
Each glow sprite needs the opaque depth under its proximity fade.
The budget limits the number of depth blits and their total area in each view.
The tone mapper still needs one full colour blit. Adding depth to that blit
would copy a full frame of depth without changing the draw count.

Run `pnpm test:perf --scene msaa-depth` to check a view that needs final depth
for depth of field. In this scene, depth and stencil share a texture.
Resolving the depth alone changes the blurred pixels on ANGLE with lavapipe.
The budget checks that WebGL resolves both together.

The `gpuSpread` of a recorded step includes its 10th percentile, median and 90th
percentile in milliseconds. One sample covers all segments of the step in a
completed GPU frame. A frame that skips the step contributes zero. A pending
or dropped frame contributes no sample.

To see which steps cost the most on slow frames, compare `slowFrameMeanMs`
across steps. It averages each step's cost on the same frames, those at or above
the **whole frame's** 90th percentile GPU time, including ties. These means add
up to the mean GPU time of those frames. Each step's own 90th percentile can
come from a different frame. The recording uses the existing GPU queries.
`pnpm perf:compare` accepts two reports with step spreads or two without them.

`recording.timings.gpuBusyShare` divides the mean GPU time of the samples that arrived by
the mean frame interval. The Performance panel and run report show the same share as a
percentage. For example, 4 ms of GPU commands in a 16 ms interval gives 25%. At low shares
the GPU may have time to lower its clock, so a change in milliseconds alone can mislead.
This ratio measures the preview's commands. It cannot tell you the GPU frequency or how busy
other applications are. Delayed samples can put the ratio above 100%. The share stays
`null` without GPU results or a positive frame interval.

### Replay a desktop view

```sh
pnpm perf:record demos/3d/platformer/game.tscn --from unit-plane-mesh.tscn --frames 120 --viewport 2013x1008 --pixel-ratio 1.9 --angle gl-egl --draws --out /tmp/platformer.json
pnpm perf:record demos/3d/platformer/game.tscn --from unit-plane-mesh.tscn --frames 120 --viewport 2013x1008 --pixel-ratio 1.9 --angle gl-egl --gesture pan-3d --out /tmp/platformer-pan.json
```

`--from` opens a different fixture first, then switches through the scene picker.
The target must appear in that picker. Hover over a scene to see the full path to pass to the command.
The run sets In-game or Play shaders on the opening scene. Scenes that share the canvas can reuse its programs.
Omit the flag for a direct load.
`perf:compare` checks that both runs opened the same scene first.

`--gesture` starts an [editor camera gesture](allocations.md) before warmup and
keeps it active during the recording. For example, `pan-3d` moves the pointer
one pixel each display frame, alternating left and right. A render worker can
receive several events between draws. The report records the input, so
`perf:compare` rejects a different gesture or a stationary run. Record both
builds with the same command. In-game has no editor camera.

Add `--cpu` to `--frames` for a DevTools CPU profile covering each measured frame.
This selects `--render-thread page` because DevTools samples the page. Use a single
view for this measurement. Combine it with `--cpu-frames` to retain the start times
too. `perf:compare` checks profile coverage and sampling intervals before comparing
the frame durations. Keep both sides on the same thread and also measure the default
worker without sampling.

Add `--cpu-frames` to both `--frames` runs to keep the CPU start and duration of each
drawn frame in `views[].cpuFrames`. In the console, use
`await textscene.profile({ frames: 240, cpuFrames: true, waitForGpu: true })`.
The timestamps belong to the recording thread's clock. Compare differences within a view.

`perf:compare` reports the median and 90th percentile across adjacent frames.
`frameIntervalMedianMs` and `frameIntervalP90Ms` measure the time from one CPU start to the next.
`cpuGapMedianMs` and `cpuGapP90Ms` measure from the previous CPU draw's end to the next start.
That gap includes waiting for a refresh and other work outside the draw. It cannot tell
you which one caused a delay. Check a browser trace when it grows while draw times fall.

`--viewport` sets the whole browser viewport in CSS pixels. `--pixel-ratio` sets the device
scale factor. The editor panels take part of the viewport. Before comparing recordings,
match the drawing buffer in `views[].device.canvas`, the camera and the quality settings.

`--angle gl-egl` requests OpenGL ES through EGL. The default requests Vulkan.
Check `views[].device.gpu` for the driver that Chromium selected.

When each run includes the GPU percentiles, `perf:compare` shows them for each view.
`lowMs`, `medianMs` and `highMs` give the 10th, 50th and 90th percentiles of whole frames.
Use `--steps` to compare the percentiles of each step as well. Slow steps can occur in different frames.

`--draws` records a second window of the same length. Use `views` for frame times and
`drawViews[].draws` to find the objects, clears and copies that take the most GPU time.
The second window times draws, clears and framebuffer blits on the GPU. In each `drawViews` entry,
`drawsOnly` is true. The GPU time of the frame and each step is null. This leaves more
room for late draw results in the queue of 16,384 queries.

For each WebGL `blitFramebuffer` call, the recorder groups copies by step,
destination size and requested attachments. The `blit` field holds `width`, `height`,
`colour`, `depth` and `stencil`. Clipping can reduce the area written. A blit adds
no geometry draw. Use `callsPerFrame` even when the driver has no GPU timer.

Record both builds with `--draws` and save them under different names.
Run `pnpm perf:compare before.json after.json --steps` to compare the `Blits` row for each view.
The row shows total calls per frame and requested pixels per frame for each attachment.
A combined depth and stencil blit counts as one call and adds its pixels to both totals.
The recorder sets `blitsRecorded` to true even if the view made zero copies.
The comparison omits the row if any view in the pair has neither this flag nor a recorded blit.

Use `msaa-3d/perf-proximity-depth.tscn` to check the region size on three quads.
Use `perf-proximity-depth-one-sample.tscn` for the same scene with MSAA off.
If the depth probe fails, the previewer blits the full frame.
A stage capture also copies the full frame so that the raw depth includes the pixels outside the quads.

Run this command on both builds to list each group of blits and its median GPU time in milliseconds.

```sh
jq -c '.drawViews[] | .draws[] | select(.blit) | [.step, .blit, .callsPerFrame, .gpuSpread.medianMs]' /tmp/platformer.json
```

For whole frames, the recorder waits three display intervals for the next frame.
It keeps the wait between five and fifteen seconds.
Per-call timing allows fifteen seconds. The preceding window excludes the extra queries.

`perf:record` and `test:perf` allow each panel 90 seconds to publish its first interval.
The slowest view sets the warm-up deadline for `perf:record`.
Each complete window sets the deadline for the next one.
`test:perf` reads the slowest interval again before each recording.
Both allow twice the interval per frame, or four times for per-call timing, up to fifteen seconds per frame.
The outer deadline gives each window at least 90 seconds. Both commands require every frame.

`perf:record` allows ten more seconds for pending GPU queries after the last frame of each measured window.
Check `timings.gpuSamples`, `timings.gpuPending` and `timings.gpuDropped` in each view.
A sample covers one frame of the requested GPU work, even when the frame has no draws.
The mean draw time counts all sampled frames. The percentiles use only the frames that
drew that source. A source with no GPU result has no time.

In the console, use `await textscene.profile({ draws: 'only', waitForGpu: true })` for
the second window. Use `draws: true` to time frames, steps and draws together. That
request also times the work between draws, so it can fill the queue sooner.

When the host supplies CPU counters, `perf:record --frames` saves `host` for
the frame window. The readings exclude the initial warm-up and the separate
draw window. They include the wait for GPU results.

If any run has host data, `perf:compare` shows host activity in `coverage`.
Runs without host data have a `null` entry. Check `hostBusyPercent` and, if
available, `hostPressurePercent` before you attribute a timing change to the
renderer. Runs with host data must agree on both `processors` and `available`.

### Check scene reads for translated shaders

`views[].timings.spatialSceneReadsPerFrame` gives the mean scene reads per frame
for translated 3D shaders. Each read collects the camera and environment. Colour
passes also collect lights.

`views[].timings.spatialBlockPacksPerFrame` gives the mean number of shared scene
blocks the renderer packs per frame. A block can keep the same values and need no
GPU upload. The Performance panel shows both counts in the 3D row when they are
nonzero.

A pass can draw many materials with one read. Depth, opaque and alpha lists count
separately. Each shadow view that draws a translated caster also counts. A pass
with no translated draw needs no read.

Generate the fixtures once on the branch with the generator. The mesh scene has
100 materials and one spatial shader. The sprite scene checks the canvas path.
Keep both files out of the commit.

```sh
node scripts/perf/passScene.mjs meshes > scenes/fixtures/perf-pass-meshes.tscn
node scripts/perf/passScene.mjs sprites > scenes/fixtures/perf-pass-sprites.tscn
```

Use the same fixtures, camera, quality settings and GPU for both builds.
Run these commands on the first build. Repeat on the second build with
`-after.json` for each output.

```sh
pnpm lint:fixtures scenes/fixtures/perf-pass-meshes.tscn scenes/fixtures/perf-pass-sprites.tscn
pnpm --filter @textscene/web-previewer build
export VISUAL_SKIP_BUILD=1
pnpm perf:record perf-pass-meshes.tscn --frames 120 --out /tmp/meshes-before.json
pnpm perf:record perf-pass-sprites.tscn --frames 120 --out /tmp/sprites-before.json
pnpm perf:record demos/3d/platformer/game.tscn --frames 120 --out /tmp/game-before.json
pnpm perf:record compatibility-lit/unit-compatibility-lit-sun-shadows.tscn --frames 120 --out /tmp/sun-before.json
```

Compare **Scene draw**, **Depth prepass** and **Shadows** in the step results.
Check the draw counts and the uniform uploads separately. If one build lacks
the counter, the comparison omits it.

```sh
pnpm perf:compare /tmp/meshes-before.json /tmp/meshes-after.json --steps
pnpm test:perf --scene sun-soft-shadow-hard-twin
pnpm test:perf --scene compatibility-sun-shadows
```

### Record live GPU particles

```sh
pnpm perf:record in-game/perf-gpu-particles-cull.tscn --in-game --frames 180 --out /tmp/idle.json
pnpm perf:record in-game/unit-in-game-particles-play.tscn --in-game --frames 180 --out /tmp/playing.json
pnpm perf:record unit-gpuparticles2d.tscn --play-shaders --frames 180 --render-thread page --out /tmp/canvas.json
pnpm test:perf --scene in-game-particle-cull
pnpm test:perf --scene in-game-particles
```

On any fixture, `--frames N` records each active view with `textscene.profile()` after
30 warm-up frames. Choose at least 30 frames. Use `--play-shaders` in the editor or
`--in-game` to run the game's cameras with shaders playing. Add `--render-thread page`
to repeat the run on the main thread. The report keeps the browser version, settings and
the device for each view. Check the actual driver before comparing frame times.

### Compare steps in live frames

Record the original build.

```sh
pnpm perf:record unit-sprite2d-magnified.tscn --frames 120 --out before.json
```

Switch to the changed build. Keep `before.json` in the directory where you run the comparison.

```sh
pnpm perf:record unit-sprite2d-magnified.tscn --frames 120 --out after.json
pnpm perf:compare --steps before.json after.json --out comparison.json
```

`--steps` matches step names within each view. For example, compare the GPU time of
**Canvas copy** with the GPU time of the whole frame. Both runs must have the same
steps and measurements. If neither run has GPU times, compare CPU times and draw calls.
If the steps differ or an earlier recording lacks them, omit `--steps`.

### Check which 3D work repeats

```sh
pnpm perf:record unit-depth-fog.tscn --frames 90 --out /tmp/still.json
pnpm test:perf --scene depth-fog
pnpm test:perf --scene depth-fog-orbit
pnpm test:perf --scene depth-fog-freelook
pnpm test:perf --scene in-game-camera3d
pnpm test:perf --scene shared-viewport-shadows
```

The Performance panel and `textscene.profile()` time **World transforms** separately from
**Camera cull**. The first includes checking three.js transform inputs and updating dirty
branches. The second counts one run per camera and sums the time to test the packed
boxes and build three's render list. **Visibility ranges** and **Occlusion culling** have their
own rows. Compare CPU time per frame in each row. A scene with several viewports can
visit the same object through several cameras in one frame.

The recording keeps these counts in `views[].timings`. A `ref:ours --gpu-time` report keeps
them in `recording.timings`. `pnpm perf:compare` compares them when both builds report them.

| Field | Work per frame |
| --- | --- |
| `worldTransformsPerFrame` | Objects refreshed by the 3D world update, including descendants of a moved node |
| `boundsUpdatesPerFrame` | Packed box rows written or cleared, including moves and changes measured by an earlier pass |
| `boundsTestedPerFrame` | Placed geometry instances tested against a camera frustum |
| `boundsInViewPerFrame` | Boxes inside or crossing the frustum before visibility ranges and occlusion |

The three depth-fog checks above must test and keep all three boxes in view on every
frame. The in-game camera must keep one. Each check requires one world update pass
and one camera cull per frame, with zero transform or bounds rewrites in the settled
recording. They use unrounded counts, so one stray update fails the check.

The [freelook gesture](allocations.md) holds S and W together and turns the view
by a fraction of a pixel each frame. Keeping all three boxes in view prevents a
camera that flies past the scene from making the cull look cheaper.

Use `--render-thread page` to check the same work on the page. For edits, [replay a
sequence of saves](#replay-your-own-saves) and compare each result with a fresh open.

### Check shadow and particle work

`depthOnlyShadowPassesPerFrame` and `colourShadowPassesPerFrame` count atlas updates
across views. A directional pass with four splits counts once. Reusing every positional
map adds no pass. Run `pnpm test:perf --scene demo-3d-platformer` for a depth-only sun and
`pnpm test:perf --scene sun-soft-shadow-hard-twin` for a hard shadow with transmittance.

The shared viewport scene shows two cameras in one world. Each sees a different light.
Both shadow maps must be reused on all 30 settled frames. Moving a box across the
two volumes also exercises invalidation in `packedBounds.test.ts`. Run
`pnpm test:godot-ref positionalShadows` for the same scene and move in Godot Forward+.

In `views[].timings`, `positionalShadowUpdatesPerFrame` counts omni, spot and area
maps drawn per frame. A cube with six faces counts as one update. Redrawing a current
map to restore its raw depth colour counts as an update in the profile and work budgets.
It spends none of Godot's face budget, since Godot already has the raw depth. A copy
that reads the depth texture directly adds no map draw. `tightShadowUpdatesPerFrame`
counts the subset culled to the camera on the first dirty frame. `positionalShadowReusesPerFrame`
counts current visible maps that the scheduler reuses without a redraw. A stale map
waiting for the face budget counts as neither a redraw nor a reuse. The previewer enables
updates for each cube that holds a slot. If a three.js host turns off `autoUpdate` after
fitting, the scheduler skips that cube and both counts until the host requests a draw
with `needsUpdate` or turns automatic updates back on. The Performance panel shows these
counts alongside the Shadows step, whose draw calls also include the directional sun.
`pnpm test:perf --scene omni-spot-lights` requires all eight maps reused at rest, even
when updating budgets. `pnpm perf:compare` compares these counters when both recordings include them.

In `views[].timings`, `particleStepsPerFrame` counts GPU simulation steps, including
preprocessing and fixed steps. `particleReadbacksPerFrame` counts requests to read a
particle pose. One read can cover several steps. Both include work between render frames,
which the **Particles** timer can miss. The Performance panel displays these rates when
there is particle work.

The cull scene has four off-screen emitters and two short bursts. Once the bursts finish,
the box stays visible and both rates should be zero. The playing scene must report both
steps and reads. The two work budgets check these conditions even when updating the draw
counts. Use the counts for the regression check and repeat wall-clock timings on an idle host.

Pass alternating before and after files from the same command to
`pnpm perf:compare before1.json after1.json before2.json after2.json`. This reports the median
and the change for each pair. It checks the fixture name, playback settings, browser, device
and canvas sizes. A live animation has no fixed image hash. Check the scene contents and run
`pnpm ref:diff` separately to compare pixels.

### Compare two builds under sustained load

With Performance on, run `await textscene.profile({ frames: 240, saturate: true })`
after the first GPU timing window appears. Each active view chooses enough draws
to fill twice the measured display interval at the current mean GPU time, up to
64 frames per tick. Each frame runs the current scene, subscribers and render
passes. The last tick stops at the requested frame count. Extra draws can slow
the page. Keep the view visible and its frame loop running.

Read `framesPerDisplayFrame` and repeat the **same count** on both builds.
For example, `saturate: 8` draws eight frames per tick. This also works before a
timing window is available. The count must be a whole number from 2 through 64.
Overlapping recordings on a view must use the same count. Automatic mode joins
an active saturated recording at its count.

```sh
pnpm ref:ours sun-soft-shadow/unit-spatial-shader-lit-sun-hard-shadow-twin.tscn --gpu-time 240 --saturate --report /tmp/pick.json
pnpm ref:ours sun-soft-shadow/unit-spatial-shader-lit-sun-hard-shadow-twin.tscn --gpu-time 240 --saturate 4 --report /tmp/twin.json
pnpm perf:lights --shadows --godot --webgl --host-gpu --saturate 4 --frames 240 --out /tmp/shadows.json
```

The commands take 120 ordinary frames to choose a count when `--saturate` has no
argument. Both fixed and automatic runs then warm up for one second at the chosen
count. The recording excludes these draws. Godot's timing run stays unchanged.
Compare both modes separately. The `mode` field is `display` by default or
`saturated` for extra frames. `displayTicks` counts the ticks used for the
measured `frames`. `warmupFrames` counts draws before measurement at the
selected load. `warmupMs` gives their time budget.

To reproduce a timing run with software rendering, pass `--lavapipe` to
`ref:ours --gpu-time`. It uses the same Chromium and Vulkan driver as the
Godot image comparisons. The default timing run still uses the host GPU.
`--canvas WIDTHxHEIGHT` specifies the drawing area in pixels, excluding the
editor panels. A timing run fails if the recording has a different size.
For the usual editor framing, pass `--canvas` alone. For a 2D comparison with
Godot, add `--2d` to open the project at zoom 1 with the origin at the top
left. The stage must fit the project rectangle. The project keeps its layout
size even on a larger stage. The opening hash covers that project rectangle.
Use the same dimensions for the timed viewport in Godot.

```sh
pnpm ref:ours dungeon.tscn --2d --canvas 1470x1263 --gpu-time 120 --report /tmp/dungeon-stage.json
pnpm ref:godot scenes/isometric/dungeon.tscn --mode 2d --width 1470 --height 1263 --gpu-time 120 --report /tmp/dungeon-engine.json
pnpm ref:diff scenes/isometric/dungeon.tscn --particles settle --views
```

Without `--canvas`, `--2d` retains the default comparison stage. Use `--canvas`
with `--2d` only when timing. The normal screenshot command takes the project
rectangle at its original dimensions.

```sh
pnpm ref:ours unit-polygon2d.tscn --canvas 95x216 --gpu-time 240 --lavapipe --report /tmp/display.json
pnpm ref:ours unit-polygon2d.tscn --canvas 95x216 --gpu-time 240 --lavapipe --saturate --report /tmp/burst.json
```

The two modes draw the same scene in a 420 × 260 window. Check
`recording.openingSha256` and the sample counts before comparing
`recording.timings.gpuBusyShare`. A software driver runs on the CPU. Record
the CPU affinity and any `LP_NUM_THREADS` setting with the results. A busy
share from this test measures that workload on that machine.

In saturated mode, FPS measures rendering throughput. Only the final frame of a
tick can reach the screen. Use enough frames for several complete ticks. A short
run may finish before the GPU returns a sample. Check the busy share even for a
saturated recording. This mode cannot guarantee a particular GPU clock.

Add `--draws` to `pnpm ref:ours --gpu-time` to record each draw, clear and blit.
If both reports measured blits, the `GPU frame` row shows total calls and requested pixels for each attachment, including zeros.
Use `pnpm perf:compare --frame-only` if the rectangle sizes change.
Each command adds a timer query. Run both builds again without `--draws` to measure the frame with less overhead.

Add `--cpu` to find functions that run during slow frames. For example, record
the dungeon at its project zoom inside a larger canvas.

```sh
pnpm ref:ours dungeon.tscn --2d --canvas 1470x1263 --gpu-time 120 --cpu --report /tmp/cpu.json
```

The command prints the median and 90th percentile CPU frame times and ranks
functions by sample count. The JSON keeps `recording.cpuProfile.frames` in draw
order. Each entry has a `startTime` and `duration` in milliseconds and a list of
`cpu.sites`. `self` counts samples inside a function. `total` counts samples with
that function anywhere on the stack, once per sample even during recursion.

The sampler requests one sample per millisecond. A fast frame can have zero
samples and still contributes its full measured duration. Warm-up, time between
frames and waiting for late GPU queries do not count. In saturated runs, each
extra frame has its own interval. Only the renderer's CPU work is timed here.
Capture without `--cpu` as well to check the sampler's effect on frame time.

`perf:compare` reports mean CPU time per frame and per step on ordinary recordings too. With `--cpu` it
also checks the sampling interval and frame coverage and compares the median,
90th percentile and longest CPU frame. Keep sampling enabled for both sides of
a pair or disabled for both.

Use the same command on both builds with a separate `--report` file for each run.
Alternate the execution order, then list each pair with its baseline first.

`ref:ours --gpu-time` starts Play shaders after the opening capture and records
`recording.playShaders`. Older reports omit that field and held the shader clock.
`perf:compare` rejects a pair with different playback settings. Use the same capture
scripts on both builds and record both again so the renderer does the same work.

On hosts with CPU counters, `ref:ours --gpu-time` takes two readings outside the
render loop, just before and after profiling the settled page. `recording.host`
covers the whole interval, including calibration, warm-up and the wait for GPU
results. `perf:compare` checks the machine and available processor counts and
shows each run's host activity beside the sample counts. `hostBusyPercent` is
the share of logical processor time in use across the system. On Linux with
pressure counters, `hostPressurePercent` is the share of wall time with at least
one task waiting for CPU time. Both include unrelated processes. Check large
differences in these numbers before attributing a frame-time change to a pass.

```sh
pnpm perf:compare old1.json new1.json old2.json new2.json --out twin-comparison.json
```

The comparison checks the opening PNG hash, capture options, browser, GPU, canvas,
warmup, recording mode and row names. The preview port may differ. The hash uses
the image taken before profiling. It cannot verify later frames or establish Godot
parity. Compare the same scene with `pnpm ref:diff` separately. For each report,
check the sample counts and busy share before interpreting a change in milliseconds.
Each step and optional draw reports its mean GPU time and calls per frame. A draw
row names the step, object and material. The default comparison requires matching
rows. Both modes require at least one GPU sample per report.

When a build splits a timing step, compare whole frames with the same capture
settings. For example, recording world transforms and camera culling separately
changes what the scene draw step measures.

```sh
pnpm perf:compare --frame-only before1.json after1.json before2.json after2.json --out frames.json
```

This option accepts GPU reports from `pnpm ref:ours --gpu-time`. It checks each
step and draw for valid measurements, then compares only the GPU and CPU frame
rows. The opening image, device and workload must still match. The report sets
`setup.frameOnly` and includes FPS, draw calls per frame and scene work counts
when all inputs recorded them. Use the default comparison for individual steps.

`recording.timings.gpuSamples` counts the recorded frames whose GPU queries completed
in time. `ref:ours --gpu-time` uses `textscene.profile({ waitForGpu: true })`. After
the last draw the view continues to render normally while the report waits for
outstanding results for up to ten seconds. The driver can return several seconds
of work at once. Only queries from measured frames count. Warm-up, later edits
and collection time stay outside the totals.

Without that option a display recording returns at the last draw and a saturated
recording waits up to two seconds. The editor ends function sampling at the last
measured frame. Its separate draw recording waits for GPU results and reports its
own sample counts in the issue so each table shows its coverage.

With a timer, `gpuSamples`, `gpuPending` and `gpuDropped` add up to the frame count.
Pending frames still have queries in flight when the report is ready. A dropped
frame lost its queries, had no usable query or exceeded a queue limit. The profiler
keeps overlay samples for ten display ticks. An explicit recording can keep up to 256
frames and 16,384 queries in flight. If results are missing, try fewer draws per tick
or repeat without per-draw timing. Without a timer the three counts stay at zero.

## Count the work behind a frame

```sh
pnpm ref:godot scenes/fixtures/unit-directional-shadow-splits.tscn --report /tmp/splits.json
pnpm ref:godot scenes/fixtures/unit-line2d.tscn --report /tmp/canvas.json
```

`ref:godot --report` reads the captured viewport on the frame that supplied the image.
It works on the software reference driver. With `--gpu-time`, the same file includes
the timing window that follows the capture. Check the renderer method, driver, adapter,
engine version and viewport size when comparing runs.

`renderer.viewport` keeps Godot's visible, shadow and canvas object, primitive and draw
counts separate. The canvas can be a nested viewport, so the size is its texture size
before the harness crops the image. In Godot 4.6.3, Forward+ reports 3D shadow draws under
`shadow`. Compatibility counts them under `visible` while keeping their primitives under
`shadow`. Add visible and shadow object counts to compare the same 3D view to the preview's
`objectsPerFrame`. Use `visible.primitives` for its `primitivesPerFrame`.

For a live edit, `perf:lights --webgl` includes those two preview counters and
`shadowDrawCallsPerFrame` in each step. This last number covers the 3D Shadows pass across
the whole frame, including any other views. The 2D shadow atlas has its own step.
Compare like cameras on a single viewport before attributing a difference to culling.
