# Measure JavaScript allocations in a running preview

Use the filename from the previewer's fixture list. A normal run prints the Performance panel report.
Add `--allocations` for a separate Chromium heap sample with the panel off.

```sh
pnpm perf:record dungeon.tscn
pnpm perf:record dungeon.tscn --allocations --out /tmp/dungeon.json
pnpm perf:record unit-spatial-shader-omni-spot.tscn --allocations --frames 240 --out /tmp/lights.json
pnpm perf:record unit-depth-fog.tscn --allocations --gesture pan-3d --frames 240 --out /tmp/pan.json
```

The recorder opens a fresh page, waits for a steady image and warms up for 30 animation frames.
It then samples the main JavaScript heap for 120 animation frames by default. The minimum is 30
because profiler startup and shutdown can overlap frame boundaries. A relative output path
starts at the repository root, the working directory of `pnpm perf:record`. The profile includes
objects collected during the recording by both minor and major garbage collection. Sampling excludes
the initial load, the screenshot and the source map lookups.

To measure camera movement, add `--gesture` with `pan-2d`, `pan-2d-cross`, `zoom-2d`,
`orbit-3d`, `pan-3d`, `zoom-3d` or `freelook-3d`. The same driver as `pnpm test:perf`
starts after the opening capture, before the warmup, and sends input each animation frame.
The heap sample includes the input events. The opening hash checks the initial view only.
The report records the gesture name, target, step and inputs so `perf:compare` can reject a
different movement pattern. Use `pnpm ref:diff <fixture.tscn> --views` to check camera images.

The `freelook-3d` gesture looks one pixel left and back with the right button down.
It holds W and S together so each rendered frame exercises flight with zero translation.
Alternating the keys let a slower render worker miss a direction and fly into different
shadow splits. The report stores `heldKeys`, so `perf:compare` rejects a pair that mixes
held keys and the older alternating keys.

To measure a view whose shaders and particle emitters step, add `--play-shaders`. The recorder turns
Display > Play shaders on after the opening capture, so `TIME` moves through the warmup and the sample.

The sample reads the page's JavaScript heap only. Add `--render-thread page` to draw the view on the page's
thread, so the sample holds the view's own work rather than the render worker's messages.

The recorder checks progress every 30 seconds and fails if the browser has delivered no frames
since the last check. On a machine with several GPUs you can pin the Vulkan device for a pair of
runs. This example selects Intel on a Linux host with Mesa.

```sh
VK_DRIVER_FILES=/usr/share/vulkan/icd.d/intel_icd.x86_64.json \
  pnpm perf:record dungeon.tscn --allocations --out /tmp/dungeon-intel.json
```

## Read the report

- `requestedFrames` is the target. A page counter counts the animation frames between the start
  acknowledgement and the stop request, including any extra ticks while the recorder communicates
  with Chromium. This count (`frames`) is the divisor. `boundaryFrames` counts ticks during the
  two commands themselves. Some of those ticks can also contribute allocations, so the rate can
  be high. Divide `bytes` by `frames + boundaryFrames` for the other end of that range. Increase
  `--frames` if the difference matters.
- `bytesPerFrame` estimates the JavaScript bytes allocated per animation frame across the page.
  It includes the preview shell and measurement overhead. It cannot tell how much memory the page
  kept, how many frames the GPU presented or how many bytes the GPU used.
- `sites` groups each function's own bytes across callers, highest first. The caller does not get
  charged for its callees. The panel's source maps name the original file and line when available.
  A `core/dist` location refers to the built JavaScript. Look in the same module under
  `packages/textscene-core/src` for the TypeScript.
- Each site's `callers` splits its bytes by immediate caller, largest share first. Each
  entry holds the caller's `frame` and the bytes allocated in the site through that caller.
  A null frame means the sampled site was the root. These bytes already count towards the
  site's total. The split helps trace a shared helper or a native sort back to its users.
  A V8 optimization can change which callers appear in the samples.
- `samples` counts the observations. Chromium varies the distance between samples around 2,048
  allocated bytes. Expect small sites to move between runs, especially for short recordings.

Print the three leading callers per site. Divide their bytes by the same frame count.

```sh
node --input-type=module -e '
  import { readFileSync } from "node:fs"
  const { frames, sites } = JSON.parse(readFileSync(process.argv[1], "utf8"))
  for (const site of sites.slice(0, 10)) {
    console.log(site.name, site.source, Math.round(site.bytesPerFrame))
    for (const { frame, bytes } of site.callers.slice(0, 3)) {
      console.log("  from", frame?.name ?? "(root)", frame?.source ?? "", Math.round(bytes / frames))
    }
  }' /tmp/dungeon.json
```

Run both revisions on the same machine with the same browser, device, viewport and frame count.
Compare the opening PNG hash (`sha256`) and canvas dimensions first. Repeat the run and compare
the range of estimates. A site can move into its caller when V8 inlines it. Check the total and
the related functions together. Use `pnpm ref:diff <fixture.tscn> --views` to check Godot parity.

## Compare several builds

Run the recorder on both checkouts. Alternate the order you run the builds. Supply each pair
to `perf:compare` with the original first and the change second.

```sh
pnpm perf:compare before1.json after1.json before2.json after2.json before3.json after3.json --out compared.json
```

The command checks the scene name, opening PNG hash, browser, device, viewport and canvas.
Use the same warmup, requested frame count and sampling interval on both sides. The number
of frames inside the profiler calls can vary. Each run uses its own measured count. The
`coverage` array keeps the frame, boundary and sample counts in input order.

The first row gives the median bytes per frame across runs on each side. The remaining rows
group samples by source file, ignoring line and column numbers that move with edits. Zero
means the profiler sampled no allocations there. A renamed file can appear under two names.
Check the original `sites` arrays for individual functions and compare the image to Godot
separately.

## Check the graphics device separately

For a GPU timing, run the preview first. Give Godot the **canvas** dimensions in that timing
report. For example, the dungeon preview on one host reported 1275 × 856.

```sh
pnpm ref:ours dungeon.tscn --2d --gpu-time 120
pnpm ref:godot scenes/isometric/dungeon.tscn --mode 2d --width 1275 --height 856 --gpu-time 120
```

Check both device names. With Xvfb, Chromium can choose a physical GPU while Godot selects
llvmpipe. On Fedora with Mesa NVK, the following command timed the same Quadro P620 as Chromium.
Use the Vulkan manifest for the device on your host. Check Godot's reported adapter again.

```sh
MESA_VK_WSI_DEBUG=sw VK_DRIVER_FILES=/usr/share/vulkan/icd.d/nouveau_icd.x86_64.json \
  pnpm ref:godot scenes/isometric/dungeon.tscn --mode 2d --width 1275 --height 856 --gpu-time 120
```

Keep these settings local to the timing command. The image comparisons use lavapipe on both sides.
