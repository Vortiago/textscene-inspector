# Measuring compute template builds

Measure what the renderer spends turning one of Godot's compute templates into
materials and the GLSL strings that three builds for those materials. This uses the
same CPU backend as the shader unit tests. There is no GL context. Driver
compilation, uploads, GPU time and frame rate are separate measurements.

Run from a checkout with its frozen dependencies installed. Give the template's
path under Godot's renderer shader directory. Each `--define` adds one line in the
order given. The first two runs warm the code. Nine timed runs follow by default.

```sh
pnpm perf:templates effects/octmap_filter.glsl --define USE_TEXTURE_ARRAY --out /tmp/array.json
pnpm perf:templates effects/octmap_filter.glsl --define USE_TEXTURE_ARRAY --define USE_HIGH_QUALITY
pnpm perf:templates effects/octmap_roughness.glsl --samples 15
```

Use one harness for both checkouts. Run one command at a time on an idle machine
and alternate their order across runs. Record the two revisions and the CPU and
Node version from the reports. The checkout selected by `--source` supplies the
template, compiler and test backend. A missing template or a failed build stops
the command.

```sh
pnpm perf:templates effects/octmap_filter.glsl --define USE_TEXTURE_ARRAY --source ../baseline --out /tmp/before.json
pnpm perf:templates effects/octmap_filter.glsl --define USE_TEXTURE_ARRAY --out /tmp/after.json
pnpm perf:compare /tmp/before.json /tmp/after.json
node --cpu-prof --cpu-prof-dir=/tmp scripts/perf/templates.mjs effects/octmap_filter.glsl --define USE_TEXTURE_ARRAY --samples 30
```

[`perf:compare`](README.md#compare-cpu-reports) checks the passes and GLSL digest in every
sample and compares the times for each phase.

Each sample starts with new pass materials and one backend shared by those
materials. `times` gives each phase's samples in order (`ms`), the median and p90 by
nearest rank, the longest sample (`maxMs`) and their sum (`totalMs`).

| Phase | Work |
| --- | --- |
| `parse` | Read and preprocess the variant and parse the stage |
| `lower` | Turn the compute stage into render passes |
| `emit` | Create the node materials and bindings |
| `glsl` | Build the vertex and fragment text for every pass |
| `total` | Elapsed time across the four phases for that sample |

Compare each entry of `programs` across runs. Each has the pass kinds, UTF-8
sizes and a SHA-256 digest of the ordered pairs of vertex and fragment text.
Hashing and disposal happen outside the timed region. Source loading and Vite
startup appear in CPU profiles and are outside the reported times.

A matching digest checks the generated text for that variant. Still run
`pnpm test:shaders:templates` against Godot, then `pnpm ref:diff` with
`--views` on the scenes using it. For the filter above, include
`unit-shader-sky-realtime.tscn` and
`scenes/fixtures/sky-fast-filter-high-quality/unit-shader-sky-realtime-high-quality.tscn`.
