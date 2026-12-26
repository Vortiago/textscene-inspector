# Inspect render targets and shader builds

In the previewer, open **Display** and enable **Performance**. Expand **Targets** for a list of
live render targets and the programs built while profiling. The tables refresh with the other
performance numbers. Leave the panel open when editing a file to watch targets and programs
change. Reusing an existing program keeps its original measurements.

For a repeatable capture, start the view with Performance already enabled. Use a filename
from the previewer's fixture list.

```sh
pnpm perf:resources sun-soft-shadow/unit-spatial-shader-lit-sun-hard-shadow-twin.tscn --out /tmp/sun.json --panel /tmp/sun.png
pnpm perf:resources dungeon.tscn --out /tmp/dungeon.json
pnpm perf:resources demos/3d/platformer/game.tscn --out /tmp/platformer.json
pnpm perf:resources demos/3d/platformer/game.tscn --render-thread page --out /tmp/platformer-page.json
```

The command launches Chromium on the host Vulkan driver, waits for scene and texture loads and
prints JSON. It uses the render worker by default. Pass `--render-thread page` to measure the
page thread and record that choice in the report. Both output paths are optional and relative to
the repository root. The image shows
the panel expanded. The JSON holds every row, even those outside the visible area. Each view
includes the graphics device, pixel ratio and canvas dimensions. Match these, the browser version
and the input files when comparing runs. Repeat measurements to account for driver caches.

In the web previewer's console, use `(await textscene.profile({ frames: 2 })).map(view => view.resources)`
to read the same data for every timed view. The resources describe the end of the recording.
The time columns describe each program's build and remain with it across recordings.

## Targets

The list includes targets bound or initialised since Performance started, including one bound
when it started. The profiler cannot enumerate earlier allocations that it never sees again.
The next bind after a resize reports the new size. Disposing a target removes its row.

- Sizes are in device pixels. The third dimension counts faces, layers or volume slices.
- Bytes estimate logical colour and depth storage, including mips and multisample buffers.
  The estimate counts 24-bit depth as one four-byte word. Float depth with stencil takes two.
  A shared texture appears in each row that uses it and counts once in the total.
  An externally managed framebuffer gets no separate row. A layered compute pass, for
  example, draws to existing layers of an array target. Only that target owns storage.
  A cube has six single-sampled faces. When WebGL draws directly to a multisampled texture,
  the estimate includes only the textures and any separate depth renderbuffer. Otherwise it
  adds the multisample storage to each resolved attachment.
- The estimate excludes driver padding, tiling, compression, temporary work, the browser's
  drawing buffer and ordinary sampled textures. Actual GPU memory use can differ.
  An unsized or unknown format gives a null size and total.

## Node builds

Each row of `resources.nodeBuilds` counts the work of three's node builder for one pass since
Performance started. `materials` counts distinct materials, `builds` counts every attempt and
`ms` totals CPU time inside the nodes handler's build call. The most expensive pass comes first.
The counts survive a material's disposal. Restart Performance to clear them.
The `other` row covers draws without a named pass.

A material may need several builds when its shader changes or a device has few texture units.
A build can also generate code the renderer already linked. To check an edit, compare the rows
before and after it in the same session.

The `demo-3d-platformer` budget covers the initial load on the test renderer. Its colour
materials each use one specialisation that fits without dropping features. The check counts
all attempts and allows one build per material. A new specialisation or a retry on a device
with fewer texture units would also fail this check. Other scenes and live edits have no such limit.

## Shader builds

The program ID distinguishes programs with the same material name. A program built before
profiling started still contributes to the program count, but has no measured build.

- **Compile** adds the CPU time in the vertex and fragment `compileShader` calls.
- **Link** measures the CPU time in `linkProgram`.
- **Check** measures the first call that observes a link result, including a wait inside it.
  The profiler uses the renderer's own queries. It adds no synchronous status check.
- **Ready by** is an upper bound in milliseconds from the first compile call to the first
  observed completion. It can include other work and time between frames. A parallel compile
  can finish before the next poll. A dash means no completion has been observed.

All times use the browser clock. A short call can measure as zero at that clock's resolution.
Use the frame and step timers to measure draw cost separately.
