# Measure JavaScript allocations in a running preview

Use the filename from the previewer's fixture list. A normal run prints the Performance panel report.
Add `--allocations` for a separate Chromium heap sample with the panel off.

```sh
pnpm perf:record dungeon.tscn
pnpm perf:record dungeon.tscn --allocations --out /tmp/dungeon.json
pnpm perf:record unit-spatial-shader-omni-spot.tscn --allocations --frames 240 --out /tmp/lights.json
```

The recorder opens a fresh page, waits for a steady image and warms up for 30 animation frames.
It then samples the main JavaScript heap for 120 animation frames by default. The profile includes
objects collected during the recording by both minor and major garbage collection. Sampling excludes
the initial load, the screenshot and the source map lookups.

## Read the report

- `bytesPerFrame` estimates the JavaScript bytes allocated per animation frame across the page.
  It includes the preview shell and measurement overhead. It cannot tell how much memory the page
  kept, how many frames the GPU presented or how many bytes the GPU used.
- `sites` groups each function's own bytes across callers, highest first. The caller does not get
  charged for its callees. The panel's source maps name the original file and line when available.
  A `core/dist` location refers to the built JavaScript. Look in the same module under
  `packages/textscene-core/src` for the TypeScript.
- `samples` counts the observations. Chromium varies the distance between samples around 2,048
  allocated bytes. Expect small sites to move between runs, especially for short recordings.

Run both revisions on the same machine with the same browser, device, viewport and frame count.
Compare the opening PNG hash (`sha256`) and canvas dimensions first. Repeat the run and compare
the range of estimates. A site can move into its caller when V8 inlines it. Check the total and
the related functions together. Use `pnpm ref:diff <fixture.tscn> --views` to check Godot parity.
