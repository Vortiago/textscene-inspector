# Measure shader edits

Run the same benchmark from one checkout against two sets of installed sources.

```sh
pnpm perf:shaders --source ../main --out /tmp/before.json
pnpm perf:shaders --out /tmp/after.json
pnpm perf:compare /tmp/before.json /tmp/after.json
```

The command uses the current checkout's workloads. `--source` changes the TypeScript
implementation. The command checks the source root before loading the parser. Omit
`--out` to print JSON. Match the CPU and Node version and repeat both runs in reverse order
on an idle machine.

[`perf:compare`](README.md#compare-cpu-reports) checks the defaults and compares one or more
pairs. With `--gc` reports it also compares the total time in collections and the longest pause.

Each sample prepares 16 materials. A spatial edit changes the bands in the weave shader from
the live reload scene. A canvas edit changes an included function's uniform declaration,
keeping the main file unchanged. Each batch uses new values.

- With `distinct: false`, the 16 materials share one edit. With `distinct: true`, each has a
  different edit. Both cases check all 16 uniform defaults and release the materials.
- `parse` times preprocessing, tokenisation and parsing. `treesPerBatch` counts distinct syntax
  trees returned in a batch. It exposes repeated work even when timing is noisy.
- `material` times the shader package's material setup, including parsing. Spatial setup builds
  the colour stages. Canvas setup defers the draw variant until a draw requests it.
- `ms` lists batch times in order. Compare `maxMs` and `totalMs` as well as the median and p90.
  Two slow batches out of 24 can disappear from the 90th percentile. Timings exclude warmup,
  reading input from disk, checking values, disposal and the turn of the event loop between edits.
  The counts and the SHA-256 digest of the defaults include the warmup.

To investigate a stall, run both checkouts again with `--gc` on Node 24.

```sh
pnpm perf:shaders --gc --source ../main --out /tmp/gc-before.json
pnpm perf:shaders --gc --out /tmp/gc-after.json
```

`collections[i]` lists V8 garbage collections during the work timed by `ms[i]`. Each entry gives
the collection type, duration in milliseconds and used JavaScript heap before and after it in
bytes. An empty list means V8 reported no collection for that batch. The benchmark never forces
a collection. Profiling has overhead and can change when a collection falls. Use ordinary runs
for comparisons of elapsed time.

Use `pnpm test:shaders:random` and `pnpm ref:diff --views` for the output comparison.
The CPU benchmark creates no WebGL context. Driver compilation and draw time need a real frame.
To profile CPU work, run `node --cpu-prof scripts/perf/shaders.mjs` and open the CPU profile
in the developer tools.
