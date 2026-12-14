# Canvas shader updates

Run from the checkout that has the benchmark. Install dependencies in both
checkouts. Use the same Node version and keep the machine idle during a comparison.

```sh
pnpm perf:canvas --source ../original --allocations --out /tmp/canvas-before.json
pnpm perf:canvas --allocations --out /tmp/canvas-after.json
pnpm perf:compare /tmp/canvas-before.json /tmp/canvas-after.json
```

Pass `--case` once per workload to focus the run. The accepted names are
`rect`, `group`, `resize`, `atlas`, `mixed`, `hdr`, `heldBatch`, `movingBatch`, `movingItem`,
`single`, `siblings`, `nested`, `spans`, `shadows`, `shadowEdits` and `readback`,
in table order.
For instance, use `--case resize` on both revisions to isolate texture
rebinding. An older renderer may fail the size check. Record that failure
separately and compare the remaining cases by name. The report records
the selected workloads and `perf:compare` requires both runs to agree.

The script compiles a CanvasItem shader and builds the renderer's actual draw
batches once. Each of the first six cases times calls to
`setCommands` or `setSource`. An animated item
can change its source, size, flip, clip, transpose and modulate while keeping
the same batch layout. The MultiMesh cases change the packed transforms.
The script runs on the CPU up to the point at which the draw is ready to upload.
It uses a 64 KiB uniform block limit. It issues no WebGL commands.

| Case | Commands in the item | Updates per sample |
| --- | --- | ---: |
| One moving rect | One rectangle | 256 |
| Refit a canvas group | One untextured rectangle fitted to a moving box on a scaled item | 256 |
| Rebind a resized texture | One texture alternates between 64 × 32 and 128 × 64 on the same object | 256 |
| Animated atlas | 1,024 rectangles in one run | 1 |
| Rects, meshes and MultiMeshes | 32 groups of four rectangles, one eight-instance MultiMesh and one mesh | 4 |
| Mixed commands in HDR 2D | The same groups with linear colours | 4 |
| Hold an item transform after a change | 4,096 rectangles, one move and 15 unchanged frames | 16 |
| Move a rectangle batch | 4,096 rectangles, a new transform on each frame | 16 |
| Move a single rectangle | One rectangle, a new transform on each frame | 512 |
| One group of canvas items | 256 items in one window | 1 |
| Sibling canvas groups | 4,096 items under 128 disjoint windows | 1 |
| Nested canvas groups | 4,096 items under 32 runs, four windows deep | 1 |
| Clipped canvas spans | 4,096 items in 128 branches, one span per branch | 128 |
| Unchanged canvas shadow atlas | 8 point lights and 512 rotated casters | 16 |
| Canvas shadow caster motion | The same lights with one caster moved each frame | 4 |
| Canvas readback row order | One RGBA8 image at the default canvas size | 1 |

The motion cases reuse the item and its commands. Each update calls the
renderer's `writeRecords`, including its check of the current world transform.
Movement changes the position and mirrors the item. The hash covers every
record at the end of each timed sample, including the final transform.

The readback case times reversing the pixel rows for capture. It gives each
capture a fresh view onto a prefilled buffer. The check hashes all bytes after
each reversal. GPU readback and PNG encoding are outside this measurement.

The shadow cases time the renderer's visibility checks, atlas updates, transform
packing and shader uniform writes. A stand-in WebGL renderer counts submissions.
The benchmark checks the redraw count and verifies that each selected caster
draws in all four quadrants. It hashes the ordered caster indices for each light
and the changed position at every redraw in a sample. Compare GPU
timings and actual shadow pixels separately with the live preview and Godot.

The three group cases measure which item boxes each group collects. Each of
eight phases changes draw keys, visibility and box identities. A direct scan
checks the contents and order of every list before timing. The digest includes
group lengths and ordered box identities on every timed frame. The measurement
excludes the scene walk, fitting and drawing.

The `spans` case times filtering and restoring the tree for each draw and walking
the remaining visible branches. It starts from the keys of an already measured
scene. Each phase changes which items the span admits. The preflight checks
draw order, item visibility and camera layers. The digest covers the keys of
the leaves seen by the camera in each timed sample.

Each case has 32 warmups and 80 timed samples by default. Use `--samples`
to select a different count of at least eight. On a rebind the script checks the
shader's texel size against the current image and includes it in the hash.
Eight phases rotate through the
sample positions. After each timed sample the script hashes each quad batch's
float and integer draw buffers, each mesh's transform, colour and instance
offset, every MultiMesh word and the box and sphere of every batch.
`perf:compare` rejects different outputs or workloads. Repeat in alternating
order and give it the before and after files in pairs. A single run is sensitive
to background activity and JavaScript optimization.

`--allocations` replays each case separately after all the timers stop.
The V8 sampling interval is 2,048 bytes. It includes objects reclaimed by both
minor and major garbage collections. `bytesPerBatch` estimates the heap bytes
allocated for one sample of the row, including all its updates. It can miss
rare allocations. A zero indicates no observed allocations. The per-function
breakdown can include runtime work and functions inlined by V8.
The estimate excludes the backing memory of external buffers and GPU resources.

Use `pnpm ref:diff` with Godot and `pnpm test:vscode:csp` for image and file
change checks. The CPU digests detect changes to the renderer's inputs to the
GPU. They cannot establish what arrives at the screen.
