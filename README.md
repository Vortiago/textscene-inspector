# TextScene Inspector

[![CI](https://github.com/Vortiago/textscene-inspector/actions/workflows/ci.yml/badge.svg?branch=main&event=push)](https://github.com/Vortiago/textscene-inspector/actions/workflows/ci.yml?query=branch%3Amain+event%3Apush)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](./LICENSE)

TextScene Inspector renders Godot `.tscn` scenes in 3D and 2D from the text alone, without Godot.

**Try it:** [vortiago.github.io/textscene-inspector](https://vortiago.github.io/textscene-inspector/)

![The VS Code extension previewing Godot's isometric dungeon demo beside its .tscn source](./docs/screenshots/vscode/vscode-dungeon.png)

## Get it

| Tool | Get it | Guide |
| --- | --- | --- |
| VS Code extension (desktop and vscode.dev) | [Marketplace](https://marketplace.visualstudio.com/items?itemName=vortiago.textscene-inspector) | [Extension README](./apps/textscene-vscode/README.md) |
| Web previewer | [Open in the browser](https://vortiago.github.io/textscene-inspector/) | [Web guide](./docs/user-guide-web.md) |
| CLI linter for `.tscn` and `.tres` | `npm install --global @textscene/linter` | [Linter README](./apps/textscene-linter/README.md) |
| Language server for any editor | `npm install --global @textscene/lsp` | [Language server README](./apps/textscene-lsp/README.md) |
| `.tscn` parser for Node and the browser | `npm install @textscene/tscn` | [Parser README](./apps/textscene-tscn/README.md) |
| Scene renderer for a React app | `npm install @textscene/renderer` | [Renderer README](./apps/textscene-renderer/README.md) |

Dev edition, with the test scenes: [textscene-inspector.pages.dev](https://textscene-inspector.pages.dev/).

## What it renders

All 240 of Godot 4.6.3's instantiable node types are parsed and linted, and most render. The [parity gallery](https://textscene-inspector.pages.dev/parity/index.html) lists what renders and where it differs from Godot.

AnimatedSprite3D shows its authored frame on a textured quad.

An AnimationPlayer plays its clips in the preview, skinned glTF meshes included. Here the enemy from Godot's 3D platformer demo plays its `walk` clip:

![The VS Code preview playing the 3D platformer enemy's walk animation](./docs/screenshots/vscode/vscode-animation.gif)

## Build from source

Requires Node.js 24+ and pnpm 9+ (on Windows: `winget configure scripts/winget-dev-setup.yaml`).

```bash
pnpm install
pnpm build
pnpm dev:web                                # web previewer on localhost
pnpm --filter textscene-inspector package   # VS Code .vsix
pnpm build:linter                           # CLI linter, then: pnpm lint:tscn <files>
```

pnpm blocks every dependency's `preinstall`, `install` and `postinstall`: the root `package.json`
sets `pnpm.onlyBuiltDependencies` to `[]`, so only a name on that list runs a script. The root's
own `prepare` and `postinstall` (git hooks, demo vendoring) are root-project scripts and still
run. If a dependency needs a build step, add its name to that list, and `pnpm check:dep-scripts`
will fail on any package outside it.

Install a `.vsix` with **Extensions: Install from VSIX…**.

## Scripts

| Command | Does |
|---|---|
| `pnpm build` | Build all packages |
| `pnpm build:site` | Build the dev edition |
| `pnpm build:pages` | Build the public edition, without dev content |
| `pnpm build:linter` | Build the CLI linter |
| `pnpm build:lsp` | Build the `tscn-lsp` language server |
| `pnpm build:tscn` | Build the `@textscene/tscn` parser package |
| `pnpm build:renderer` | Build the `@textscene/renderer` package |
| `pnpm lint:tscn <paths>` | Lint `.tscn` and `.tres` paths |
| `pnpm test` | Unit tests |
| `pnpm check:goldens [--base <rev>]` | Check new golden fixture headers against tracked tests before capture. The default base is the merge base with `origin/main`, or `HEAD` if unavailable. |
| `pnpm test:visual` | Golden images, exact pixel match |
| `pnpm test:visual:update` | Rewrite the golden images |
| `pnpm test:visual:measure <logs>` | Refresh the scene seconds that balance the CI shards, from `gh run view --log` output |
| `pnpm perf:record <fixture.tscn>` | Print a Performance panel run or [sample JavaScript allocations](scripts/perf/allocations.md) with `--allocations` |
| `pnpm test:perf` | Work budgets: each budget scene's draw calls and render step runs per frame, against `scripts/perf/budgets.json` |
| `pnpm test:perf:update` | Rewrite the work budgets from a run |
| `pnpm perf:lights` | [Measure spatial lighting work](scripts/perf/README.md) on the CPU or replay live edits with `--webgl` |
| `pnpm perf:canvas` | [Measure CanvasItem command updates](scripts/perf/canvas.md) and sample allocation sites with `--allocations` |
| `pnpm perf:compare <before.json> <after.json>` | [Check CPU benchmark outputs and compare timings across paired runs](scripts/perf/README.md#compare-cpu-reports) |
| `pnpm test:gpu` | The sky layer passes in headless Chromium: a uniform sky keeps its colour, and no layer goes below black |
| `pnpm perf:resources <fixture.tscn>` | [Record live render targets and shader builds](scripts/perf/resources.md) |
| `pnpm test:renderer-consumer` | The packed `@textscene/renderer` in a plain Vite React app: it builds and renders a scene in headless Chromium |
| `pnpm perf:shaders` | [Measure CPU work to prepare materials after shader edits](scripts/perf/shaders.md) |
| `pnpm test:vscode:csp` | The preview draws in the real VS Code webview, under its CSP |
| `pnpm --filter textscene-inspector test:integration` | VS Code integration tests |
| `TEXTSCENE_VSCODE_VERSION=min pnpm --filter textscene-inspector test:integration` | The same tests on the oldest VS Code that `engines.vscode` accepts |
| `pnpm vsc:package && pnpm --filter textscene-inspector test:installed` | The packaged `.vsix` in a clean VS Code: activation, commands, lint and preview |
| `pnpm --filter textscene-inspector test:web` | The browser build in VS Code for the Web, as vscode.dev runs it: activation, commands, lint, Outline and the preview tab |
| `pnpm test:vscode:web-preview` | In VS Code for the Web, a local folder's scene previews from the editor title button: the tree lists the root and the viewport paints. Run it after `test:web`, which builds the web bundle |
| `pnpm check` | The pre-push checks, for every change since `origin/main`, uncommitted files included |
| `pnpm pr:state [--base <ref>] [--pr <n>] [--out <file>]` | The facts a report of a pull request needs: the head, the changed baselines and scenes, the added lines that defer work, the exemption tables edited and the test-only exports. With `--pr` it adds the checks on the head and groups startup failures on that commit by workflow and branch. Runs triggered by `workflow_run`, including Labeler, use the default branch commit. Check those in GitHub Actions. It fails when the body gives an added limit line no owner, and when a scope cut names no owner in the body, in an added line of a document or in an issue the pull request closes. With `--out` it writes the report to a file too |
| `pnpm scope:issues [<number>...]` | Each scope cut with no owner in the open issues, or in the issues named: an item of an `Out of scope` list, or a line that puts work off, with no issue number and no `no issue:` reason. It fails when it finds one. Run it by hand before a plan goes to its owner |
| `pnpm lint` | ESLint |
| `pnpm format` | Prettier |
| `pnpm format:check` | Prettier check, as in CI |
| `pnpm type-check` | Type check |
| `pnpm clean` | Remove build output |

## Documentation

- [ARCHITECTURE.md](./ARCHITECTURE.md): design
- [CONTRIBUTING.md](./CONTRIBUTING.md): how to contribute
- [RELEASING.md](./RELEASING.md): how to release
- [REFERENCES.md](./REFERENCES.md): external docs
- [docs/user-flows.md](./docs/user-flows.md): manual checks
- [GitHub issues](https://github.com/Vortiago/textscene-inspector/issues): open work

## License

MIT
