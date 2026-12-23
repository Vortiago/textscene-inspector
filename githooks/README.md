# Git hooks

Git runs the hooks in this directory before a commit and before a push. `pnpm install` points
`core.hooksPath` at it for the current worktree. If the install prints commands, run them in the
printed order.

| Hook | Runs | Checks |
| --- | --- | --- |
| `pre-commit` | `pnpm exec lint-staged`, then `scripts/githooks/stagedGoldens.mjs` | eslint, Prettier and `comments:check` on the staged files and the scene lint, as [`lint-staged.config.mjs`](../lint-staged.config.mjs) sets. Then `check:goldens` for a staged chapter or fixture, after the writers finish |
| `commit-msg` | `.claude/skills/conventional-commits/commit-msg.sh` | The commit header: a [Conventional Commit](https://www.conventionalcommits.org/) |
| `pre-push` | `scripts/githooks/prePush.mjs` | The static checks that match the pushed files and the tests beside them, from `scripts/githooks/prePushPlan.mjs` |

The pre-push hook runs the tests beside each pushed file: `<name>.test.ts` and `<name>.*.test.ts`
beside `<name>.ts`, and each pushed test file. CI runs the whole suite, the builds and the packaging
on each pull request that changes code and on `main`. To run every test that imports a file, run
`pnpm exec vitest related --run <files>`.

A push also runs each test that scans a whole tree when it changes or deletes a file in that tree.
`readSourceSweeps` in `scripts/githooks/sourceSweeps.mjs` finds the scans of the code from the text of
the tests and of the helpers they import, so a new one needs no entry. `TREE_SCANS` in
`scripts/githooks/prePushPlan.mjs` lists the scans of a narrower or another tree:

| A push changes | The hook runs |
|---|---|
| Code of a package or an app, or a script | Each test of that package, or of `scripts/`, that walks its files or lists a whole registry |
| Code under `packages`, `apps` or `scripts` | Each test that does so and names a path outside its package |
| A source file of core | The export, live-patch, grammar, material, texture and render-contract scans |
| A comparison sheet, `docs/comparison/` or `README.md`, or a source file of core | `scripts/compare-docs/sheets.test.mjs` |
| A source file of a package or an app | `scripts/frameGarbage/frameReach.test.mjs` |
| A tracked file that is not a binary payload | `scripts/godot-source-decoupling.test.mjs` |
| Code under `src/` of core, the previewer or an app, or under `scripts` | `packages/textscene-core/src/degreeConversion.test.ts` |
| Code under `packages`, `apps` or `scripts`, or `THIRD-PARTY-NOTICES.md` | `scripts/third-party-notices.test.mjs` |
| A file in `scripts/visual/scenes/` or `scripts/visual/baselines/` | `scripts/visual/scenes.test.mjs` and `scripts/ci/goldensComment.test.mjs` |
| A `.tscn`, `.tres` or `project.godot` file under `scenes/`, `scenes/fixtures/negative-fixtures.json`, or a source file of core | The fixture lint, the parse of every scene and the paint order of the 2D fixtures |
| A `.glb` fixture, or an `.import` file under `scenes/` | The scan of the GLB node order, or of the import parameters |
| An ADR, or a document of the root or of `docs/` | The scan of the ADR numbers, and of the scope cuts |
| A document or a code file, each of which can name a file | `scripts/deadFileCites.test.mjs` |
| A workflow file | Each test that reads a workflow |
| Code of core, the dev kit or `scripts/` that is no test | `scripts/githooks/sourceSweeps.test.mjs` |

A change to a test file runs the code scans of the first two rows, and the decoupling,
degree-conversion, notices and file name scans. The other rows leave test files out.

A pushed TypeScript file type-checks its package and every package that depends on it. A change
in `apps/textscene-web` checks only the web previewer. A change in `packages/textscene-core`
checks core and each app. Core, the dev kit and the CLI linter run only `type-check:tests`, because
their tests project already holds every source file. CI runs `type-check` for them too.

Core's `type-check:tests` keeps its last result in `tsconfig.tests.tsbuildinfo`, so a later run
checks only the changed files and the files they affect. Delete the file to check every file
again.

A change to the toolchain (`package.json`, the lockfile, a `tsconfig`, a vitest, eslint or
Prettier config, or a hook) runs the static checks over the whole repository: `format:check`,
`lint`, `canonical --check`, `type-check:all` and `type-check:tests`. It still
runs the tests beside the pushed files. A push that changes code under a package's `src/` or under
`scripts/` runs `canonical --check`, which fails on a `@canonical` tag that is on no export. A push
that changes code runs `comments:check`, which fails on a comment the push adds or changes that breaks
the Comments rules in `AGENTS.md`, and `exports:check`, which fails on a new export that fewer than
three test cases beside it call, a shared helper without a `@canonical` tag, or a copy of a canonical
helper. `exports:check` runs the tests on disk, so a push of a commit that is not checked out, or from a
tree with uncommitted or untracked files, leaves it to CI. A push that changes a chapter file under
`scripts/visual/scenes/` or a fixture scene, or deletes a test that a fixture can cite, runs
`check:goldens`.

A push that changes a source of a package the VS Code webview bundles, or the lockfile, runs
`check:bundle-size:push`. It builds the webview in about 10 seconds, fails over the budget, and prints
the gzipped bytes against the base commit's measure from the `Bundle size of the base` workflow.
The build reads the working tree, so a push of a commit that is not checked out leaves the measure to CI.
A push that changes only files no check reads runs nothing.
`FULL_VALIDATE=1 git push` runs the full `pnpm validate`.

The hook stops at the first check that fails. Below the tool's output, it prints the command that
reruns that check, and `pnpm check`, which reruns every check.

eslint and Prettier check only the files that changed since their last run. eslint keeps its cache
in `.eslintcache`, and Prettier keeps its cache in `node_modules/.cache/prettier/`. Each tool
discards its cache when its configuration or version changes. Delete a cache to check every file
again.

## Run the push checks before a commit

`pnpm check` runs the checks that the pre-push hook picks, for every change since the branch left
`origin/main`. Commits, staged and unstaged edits and untracked files all count. Run it before a
commit to fix what the push would refuse. Without `origin/main`, it runs the static checks over the
whole repository.

## Skip the hooks

`HUSKY=0` skips every hook, and `HUSKY=0 pnpm install` installs none. The name stays because
existing tools already set it. `git commit --no-verify` skips the pre-commit and commit-msg hooks.

Skip a hook only for a work-in-progress commit on your own branch. CI still runs its checks. Claude Code cannot use `--no-verify`:
`.claude/hooks/check-no-verify.mjs` blocks it.

## Change a hook

1. Edit `githooks/pre-commit` or `githooks/pre-push`.
2. Keep the file executable: `git ls-files -s githooks` shows mode `100755`.

## When a hook does not run

1. Run `git config --show-origin core.hooksPath`.
2. If the value is not `githooks`, run `pnpm prepare`.

To run the checks without a commit or a push, run `pnpm exec lint-staged`, `pnpm check` or
`pnpm validate`.
