# Development

TextScene Inspector builds from source with Node.js and pnpm. The sections below give the steps and
every root script.

## Build from source

Requires Node.js 24+ and pnpm 11+ (on Windows: `winget configure scripts/winget-dev-setup.yaml`).

```bash
pnpm install
pnpm build
pnpm dev:web                                # web previewer on localhost
pnpm --filter textscene-inspector package   # VS Code .vsix
pnpm build:linter                           # CLI linter, then: pnpm lint:tscn <files>
```

pnpm blocks every dependency's `preinstall`, `install` and `postinstall`. `allowBuilds` in
`pnpm-workspace.yaml` names each dependency that has such a script, and only a name set to `true`
runs it. `pnpm install` fails with `ERR_PNPM_IGNORED_BUILDS` on a dependency with a script that
`allowBuilds` does not name. The root's own `prepare` and `postinstall` (git hooks, demo vendoring)
are root-project scripts and still run. If a dependency needs a build step, set its name to `true`.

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
| `pnpm check:goldens [--base <rev>]` | Check the chapter of every golden, and the fixture header of each new golden against tracked tests, before capture. The default base is the merge base with `origin/main`, or `HEAD` if unavailable. |
| `pnpm test:visual` | Golden images, exact pixel match |
| `pnpm ci-like <gate command>` | Run a visual or E2E gate as CI does: on one core, without the cloud container's fast SwiftShader |
| `pnpm test:visual:update` | Rewrite the golden images |
| `pnpm test:visual:measure <logs>` | Refresh the scene seconds that balance the CI shards, from `gh run view --log` output |
| `pnpm perf:record <fixture.tscn>` | Print a Performance panel run, [record live frames](../scripts/perf/README.md#record-live-gpu-particles) with `--frames N` or [sample JavaScript allocations](../scripts/perf/allocations.md) with `--allocations` |
| `pnpm test:perf` | Work budgets: each budget scene's draw calls and render step runs per frame, against `scripts/perf/budgets.json` |
| `pnpm test:perf:update` | Rewrite the work budgets from a run |
| `pnpm perf:lights` | [Measure spatial lighting work](../scripts/perf/README.md) on the CPU or replay live edits with `--webgl` |
| `pnpm perf:canvas` | [Measure CanvasItem command updates](../scripts/perf/canvas.md) and sample allocation sites with `--allocations` |
| `pnpm perf:compare <before.json> <after.json>` | [Check CPU benchmark outputs and compare timings across paired runs](../scripts/perf/README.md#compare-cpu-reports) |
| `pnpm test:gpu` | The sky layer passes in headless Chromium: a uniform sky keeps its colour, and no layer goes below black |
| `pnpm perf:resources <fixture.tscn>` | [Record live render targets and shader builds](../scripts/perf/resources.md) |
| `pnpm test:renderer-consumer` | The packed `@textscene/renderer` in a plain Vite React app: it builds and renders a scene in headless Chromium |
| `pnpm perf:shaders` | [Measure CPU work to prepare materials after shader edits](../scripts/perf/shaders.md) |
| `pnpm test:vscode:csp` | The preview draws in the real VS Code webview, under its CSP |
| `pnpm --filter textscene-inspector test:integration` | VS Code integration tests |
| `TEXTSCENE_VSCODE_VERSION=min pnpm --filter textscene-inspector test:integration` | The same tests on the oldest VS Code that `engines.vscode` accepts |
| `pnpm vsc:package && pnpm --filter textscene-inspector test:installed` | The packaged `.vsix` in a clean VS Code: activation, commands, lint and preview |
| `pnpm --filter textscene-inspector test:web` | The browser build in VS Code for the Web, as vscode.dev runs it: activation, commands, lint, Outline and the preview tab |
| `pnpm test:vscode:web-preview` | In VS Code for the Web, a local folder's scene previews from the editor title button: the tree lists the root and the viewport paints. Run it after `test:web`, which builds the web bundle |
| `pnpm check` | The pre-push checks, for every change since `origin/main`, uncommitted files included |
| `pnpm pr:state [--base <ref>] [--out <file>]`<br>`pnpm pr:state [--base <ref>] --pr <n> --out <file>` | The facts a report of a pull request needs: the head, the changed baselines and scenes, the added lines that defer work, the exemption tables edited and the test-only exports. With `--pr` it adds the checks on the head, the Claude and the Codex review of the head, and groups startup failures on that commit by workflow and branch. Runs triggered by `workflow_run`, including Labeler, use the default branch commit. Check those in GitHub Actions. It counts a Claude review that the `claude-review` label starts. A `/claude-review` comment runs on the default branch commit, so it does not count. It fails when no Claude or Codex review passed on the head, when the body gives an added limit line no owner, and when a scope cut names no owner in the body, in an added line of a document or in an issue the pull request closes. It fails when the head on GitHub is not the local one, and when the working tree has a change. It fails when `--base` is not `<branch>` or `origin/<branch>` of the branch that the pull request goes into. It fails while a changed text file that REVIEW.md covers has no local review of its present text. It also fails while a table of its state file leaves a finding, a repeated kind of fault or a case of the family open. The file of `--out` holds [those tables](../scripts/pr-state/README.md) and keeps them on each run. Keep it outside the repository |
| `pnpm review:local [--base <ref>] [--trust-branch]` | Review each group of changed files with `claude`, with the bar, the model and the effort of the GitHub review. It has read-only git and file tools and no access to GitHub, so it does not read the pull request's body. It needs a clean working tree, and logs each finished group for `pr:state`. After a new commit it reads only what changed in a file since its last review. It stops when the branch changes a file in a `.claude` folder, until you trust the branch with `--trust-branch`. The command is a script of the branch itself, so leave the branch of a contributor you do not know to the GitHub review |
| `pnpm scope:issues [<number>...]` | Each scope cut with no owner in the open issues, or in the issues named: an item of an `Out of scope` list, or a line that puts work off, with no issue number and no `no issue:` reason. It fails when it finds one. Run it by hand before a plan goes to its owner |
| `pnpm lint` | ESLint |
| `pnpm format` | Prettier |
| `pnpm format:check` | Prettier check, as in CI |
| `pnpm type-check` | Type check |
| `pnpm clean` | Remove build output |
