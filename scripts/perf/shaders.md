# Measure shader edits

Run the same benchmark from one checkout against two sets of installed sources.

```sh
pnpm perf:shaders --source ../main --out /tmp/before.json
pnpm perf:shaders --out /tmp/after.json
```

The command uses the current checkout's workloads. `--source` changes the TypeScript
implementation. The command checks the source root before loading the parser. Omit
`--out` to print JSON. Match the CPU and Node version and repeat both runs in reverse order
on an idle machine.

Each sample prepares 16 materials. A spatial edit changes the bands in the weave shader from
the live reload scene. A canvas edit changes an included function's uniform declaration,
keeping the main file unchanged. Each batch uses new values.

- With `distinct: false`, the 16 materials share one edit. With `distinct: true`, each has a
  different edit. Both cases check all 16 uniform defaults and release the materials.
- `parse` times preprocessing, tokenisation and parsing. `treesPerBatch` counts distinct syntax
  trees returned in a batch. It exposes repeated work even when timing is noisy.
- `material` times the shader package's material setup, including parsing. Spatial setup builds
  the colour stages. Canvas setup defers the draw variant until a draw requests it.
- Times are milliseconds per batch. The median and 90th percentile leave out the warmup batches,
  reading input from disk, checking values, disposal and the turn of the event loop between edits.
  The report includes the counts and a SHA-256 digest of the defaults, including the warmup.

Use `pnpm test:shaders:random` and `pnpm ref:diff --views` for the output comparison.
The CPU benchmark creates no WebGL context. Driver compilation and draw time need a real frame.
To profile CPU work, run `node --cpu-prof scripts/perf/shaders.mjs` and open the CPU profile
in the developer tools.
