# The VS Code webview loads one script file

- Status: Accepted.
- Related: ADR-0042 (the procedural-texture worker, which the script starts from a `blob:` URL).
- Amends: ADR-0055 (the webview bundle ceiling).

## Context

Desktop VS Code serves every file a webview fetches through the webview's service worker. Since
VS Code 1.130, that worker lets at most 32 response bodies from the host be open at one time
(`maxActiveHostResourceResponseBodies` in `src/vs/workbench/contrib/webview/browser/pre/service-worker.js`).
Every preview of the extension has the same webview origin, so all previews share the 32 places.

A preview that closes during its load keeps the places of its open requests. The worker frees a
place only when its request ends, and a request to a closed preview ends at the worker's 30 s
timeout (`resolveTimeout`). A request that finds no free place waits, and it gives no error.

The webview built with code splitting fetched 77 files at once on load. One preview closed during
its load took all 32 places, so every preview opened in the next 30 s loaded nothing, and a capture
ended at its 30 s load deadline (#2075).

## Decision

**The VS Code webview builds as one script file and one stylesheet.** The esbuild build of
`apps/textscene-vscode` sets `splitting: false`, so a dynamic `import()` in core is bundled into
`dist/webview/webview.js`. A preview closed during its load then holds at most two places.

`pnpm check:bundle-size` fails when the build writes a script beside `webview.js`, and when the
script is over its gzipped budget. `scripts/check-bundle-size/webviewBudget.mjs` holds the check, and
`scripts/check-bundle-size/budgets.mjs` holds the budget.

### Size budgets

`scripts/check-bundle-size/budgets.mjs` holds a fixed gzipped budget for each gated bundle: the
webview script and the public web previewer's first paint. These budgets replace ADR-0055's
1,150,000 B.

- A pull request does not raise a budget to fit its own growth. Only the repository owner raises a
  budget, as a change to `budgets.mjs` alone, at most once per milestone.
- Each pull request that changes code gets a "Bundle size" comment
  (`.github/workflows/bundle-size-comment.yml`) with the bytes each bundle adds against its base, the budget and the headroom. The base's measures come
  from `.github/workflows/bundle-size-base.yml`, which runs on each push to `main` and
  `feature/shader-translator`. When the base commit has no measure yet, the comment compares with the
  newest older measure and says so. The comment works for a pull request from a fork.
- The comment reads the budgets from the pull request's own CI run, which a fork controls. The
  change to `budgets.mjs` in the diff is what shows a raised budget.
- A pull request that adds bytes says in its description what it tried to remove them. A review
  fails growth that has no reason.
- Each branch keeps its own budgets. A merge between the branches keeps the budgets of the branch
  it merges into, and the owner sets new budgets when the shader port reaches `main`.

A budget is the measured size when the owner sets it, plus the planned growth of the milestone. The
planned growth is the number of planned changes times the median growth of one change. On
2 December 2026 the budgets cover the 25 planned shader slices to T23 and two weeks of `main`, at the rates below.

| Bundle | `main` | `feature/shader-translator` |
| --- | ---: | ---: |
| Webview script, measured | 1,821,423 B | 2,458,514 B |
| Webview script, budget | 1,883,000 B | 2,631,000 B |
| Public first paint, measured | 1,317,598 B | 1,484,828 B |
| Public first paint, budget | 1,361,000 B | 1,563,000 B |

`main` grew 30 KB a week in the webview script and 21 KB a week in the public first paint (24
November to 2 December 2026). A shader slice grew the webview script by a median 4,429 B (13 slices,
25 November to 2 December 2026, without the one-off gl_compatibility light code) and the public first
paint by a median 1,397 B.

The shader translator adds about 464,000 B to the script. The groups below gzip alone, so they are shares
of that growth, not exact bytes:

| Group | Gzipped alone | What it is |
| --- | --- | --- |
| Godot's GLSL template text, all 91 files | 192,531 B | The shader source the translator links into |
| `godot/variant`, `string`, `expression`, `math` | 148,200 B | Godot's Expression and Variant, for `#if` |
| `shaders/language` | 99,821 B | The Godot shading language parser |
| `shaders/template` | 47,515 B | Template parse, link and emit |
| The spatial and sky translators | 52,960 B | `shaders/uniforms`, `spatial`, `sky` and the rest |
| `godot/classdb`, `io`, `crypto` and so on | 19,546 B | Decompression and hashes for `#if` file reads |
| The draw side of the translated shaders | 13,865 B | `r3f/sky`, `r3f/spatialShader` and the rest |

The run time reads 16 of the 91 template files now. The script ships all 91, which later slices of
the translator read, at about 140,000 B over the 16 alone.

## Consequences

- The whole script loads on each preview open: about 2.44 MB gzipped, where the canvas-paint
  closure of the split build was about 1.07 MB. A local load of the two builds took the same time,
  about 0.5 s.
- A dynamic `import()` in core stays lazy in its evaluation, and the web previewer and the
  renderer package keep their own chunks.
- A cut-off copy of the script still fails its import, and the panel loads a new document once
  (`webviewLoadFailed`). No chunk can fail after the page runs.
- About 16 previews closed during their load within 30 s still fill the 32 places. Only VS Code can
  free a closed preview's places sooner (#2077).
- `check:bundle-size` is the guard, not an integration test. A test that fails on the split build
  needs about 10 previews closed during their load, and these hold places that the suites around
  it need for 30 s.
- The web previewer keeps its chunks, so `pnpm check:bundle-size:web` guards its first paint
  (`scripts/check-bundle-size/webFirstPaint.mjs`): the entry scripts and their static imports. It
  fails when they hold a module loaded only on demand, that is a dynamic `import()` target or a
  module no static import from the entry reaches. The web previewer job checks this for the dev
  edition, and `pnpm build:pages` checks it for the public edition. Only the public edition also
  fails over its budget.
  The dev first paint holds the generated fixture manifest, which grows with each fixture. The
  three.js chunk holds only the three.js build, so the addons a dynamic `import()` reaches stay out
  of it.
