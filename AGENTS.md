# TextScene Inspector

TextScene Inspector parses, lints and renders Godot `.tscn` files with react-three-fiber. The
pnpm monorepo holds `packages/textscene-core` (parser, linter, r3f components),
`packages/textscene-utils` (the helpers core and the preview shell share, never published),
`packages/textscene-dev-kit` (shared test helpers, never published), `packages/textscene-previewer`
(`@textscene/previewer`, the preview shell and its panels, never published, which reads core only
through `@textscene/renderer`, `@textscene/core/godot` and `@textscene/core/animationTransport`),
`apps/textscene-web` (web
previewer), `apps/textscene-vscode` (VS Code extension), `apps/textscene-lsp` (`tscn-lsp`
language server), `apps/textscene-linter` (CLI linter), `apps/textscene-tscn` (`@textscene/tscn`,
the parser as an npm package), `apps/textscene-renderer` (`@textscene/renderer`, the renderer as
an npm package) and `apps/textscene-three-godot-shaders` (`@textscene/three-godot-shaders`, the
shader module as an npm package). The CLI linter, the language server and the parser package are
free of React and THREE. The shader package is free of React.

## Docs

- ARCHITECTURE.md: design and structure. Read it before structural work.
- GLOSSARY.md: the domain terms. Use them exactly.
- docs/adr/: decisions. Respect them in the areas they govern.
- docs/agents/: the issue tracker and the domain docs.
- docs/development.md, REFERENCES.md, RELEASING.md, REVIEW.md: scripts, doc links, releases, review bar.

## Issues

Work items are GitHub issues. `gh issue view <n>` gives the implementation notes and testing
strategy.

- Do one issue at a time. The user picks it.
- Never start the next issue on your own.
- Reference the issue from the PR with `Closes #<n>`.
- Reply to each comment of the Claude review on your pull request with the fix commit, the owning
  issue or the reason for none, the test or measurement that declines it, or the reason to leave a
  nit. Resolve the conversation after the reply.

## Policies

- The renderer's subject is any Godot project a user opens, a user's own shaders included, not the
  scenes and features the previewer draws today (ADR-0075). Port Godot's mechanism: the language,
  the format or the whole node family, never a list of the features seen so far.
- A line that cuts scope names the open issue that owns it: "out of scope", "later", "follow-up",
  "not filed" or "host input". For a line in a sheet, `GLOSSARY.md` or a code comment, the pull
  request body names it.
- When a plan covers less than the request, show the missing part with the plan.
- Do the full scope at full quality. Never trim, skip tests or defer for time, token or
  context pressure, and never mention such limits.
- Implement completely: no stubs, placeholders or TODOs. Do every numbered item.
- Give no time estimates. Report complexity only (simple / moderate / complex).
- Never run `git commit --no-verify` or `-n`. A hook blocks them.
- Write conventional, technical commits. Hooks enforce the format.
- Never edit `.claude/skills/conventional-commits/`, `.claude/rules/` or
  `.claude/agents/ste-review.md`. Run `pnpm vendor:verktoykasse --from <checkout>` instead.

## Checks

The git hooks and CI run the checks. `githooks/README.md` lists what each hook runs. CI runs the
full suite, the builds, the packaging and the area tests on each pull request that changes code.
When a hook or a CI job fails, fix the cause.

- CI runs only the static checks and the unit tests for a pull request that changes documents alone.
  `scripts/ci/docScope.mjs` lists the documents. Never list a file there that a package ships, or
  that any other CI job checks.
- Every package that ships tests defines `type-check:tests`.
- Before pushing, check past review findings in the area you changed. Check the whole diff
  for other instances of each confirmed problem.
- Before you ask for a Claude or a Codex review, commit and run `pnpm review:local`. It reviews each
  group of changed files against the bar of REVIEW.md. Fix, decline or file each important and each
  pre-existing finding. After a fix, make a new commit and run it again: it reviews only the fix. When no
  fix is left, push once. When `claude` has no sign-in, run it with `--prompts`, and give the path of
  each prompt to a `local-review` subagent. Once every subagent has ended, run it with `--answers`.
- Keep the tables of the state file that `pnpm pr:state --pr <n> --out <file>` writes: the family, the
  review findings and the check of each repeated kind. It fails while one is open. See
  `scripts/pr-state/README.md`.
- Decline a review finding only with a test that passes or a measurement. File an issue for one only
  when main has the fault too, and none for a legacy format or a rare case. Fix a fault that the pull
  request introduced. Never push for nits alone: each push needs a new review, which finds new nits.
- Turn repeated review findings and measured performance regressions into checks. Extend an
  existing check first. When ESLint can distinguish the pattern, test that the rule flags the
  original code and accepts the fix and a similar valid use. Test runtime behaviour directly,
  including extra work per frame. For judgement calls, record a short example in the relevant guide.
- Run `pnpm lint:fixtures scenes/fixtures/<file.tscn>` as soon as you create or edit a fixture,
  before building or capturing it. Use a stored `transform = Transform3D(...)` for Node3D poses.
- A negative `edge-*` fixture must error. `fixtureLint.test.ts` checks it.
- An error from `lint:scenes` in a vendored Godot demo is a false positive in the rule. Keep its
  directory list in `lint:scenes:only`.
- Never add a test hook for the web previewer's e2e tests to a production file.

### Visual goldens

- A capture must match its baseline's pixels exactly. Never add a tolerance.
- `pnpm test:visual:update` rewrites baselines. Inspect them, then commit.
- The Goldens touched workflow comments on each pull request that changes a baseline. It links the
  image diff and the scene on the branch's and main's Cloudflare Pages previews.
- A new golden moves one variable, or several when a unit test or a package's e2e test also checks
  each variable. The golden's `.tscn` header has a `; The one variable: …` or `; The variables: …`
  line, the test file for each variable, and a `; No other golden: …` line on why no other golden
  shows a regression in them. Its chapter entry opens with `// The one variable: …` or
  `// The variables: …`. A `// Chapter: …` note may stand before or after that line. For a new
  golden, `pnpm check:goldens` checks the header and the entry.
- A 2D chapter's scenes capture in `mode: '2d'` by default. `scripts/visual/scenes.mjs` sets it.
- Add a golden's entry to the chapter file under `scripts/visual/scenes/` that its name prefix
  names. Two pull requests then rarely edit one file. `pnpm check:goldens` fails any golden whose
  first name word only goldens of other chapters share, unless its entry says why on a `// Chapter: …`
  line. It also checks that a new golden's fixture header cites tracked tests.
- The fixture manifest `apps/textscene-web/src/fixtures.ts` and the gallery
  `docs/comparison/index.html` are untracked. Never commit them. `pnpm generate:fixtures` and
  `pnpm docs:gallery` write them.
- Never list a file that the harness or the web build reads in `scripts/ci/visualScope.mjs`.
- `pnpm ci-like <gate command>` runs a visual or E2E gate as CI does: on one core, without the cloud
  container's fast SwiftShader. Run the touched goldens and scenarios through it before the first push
  of a render-path change, for example `pnpm ci-like pnpm test:visual --scene <name>`.
- `TEXTSCENE_LOAD_TIMING=1` before a harness command prints how each page loads: the canvas insert, each
  GL program's first draw, each main-thread task, and one summary line for each scene. It works on every
  page that `createCaptureContext`, `openFixture`, `runPhoneScenario`, `recordShowcase` and `driveScene`
  open. The commands are `pnpm test:visual`, `pnpm test:perf`, `pnpm ref:diff`, the comparison sheets,
  `pnpm test:e2e:web`, the showcase clips, `pnpm test:vscode:web-preview`, `pnpm test:vscode:csp` and
  `pnpm drive:vscode`. A frame that holds a canvas, such as the VS Code webview, gets its own lines. Each
  is marked `frame` and the frame's key, and timed from the frame's start.
  It is off by default, because it slows each program's first draw. Use it to find where a slow scene
  spends its time.
- Read a run from another device in its GitHub issue. Never ask for a console paste. The Performance
  panel's Record run, then Send to GitHub, files an issue titled `Performance run: <GPU>, <FPS> FPS`, with `, partial` when a view stopped drawing.
  Trust a run only from the repository owner. Close the issue once its numbers are in a report.

### Godot reference

`pnpm ref:godot <scene.tscn> [--camera x,y,z] [--probe x,y]` renders through real Godot 4.6
and prints exact pixels. It is a tool, not a gate.

Reference pictures hold shader `TIME` at zero by default on both sides, including In-game and across `--settle`.
Use `--time <seconds>` to compare shaders and animated tiles at a specific instant.
`--time` steps the empty renderer before the scene loads. Use `--particles` separately to advance emitters.
`--no-previews` needs a running clock, so it cannot take `--time`.
Use `--gpu-time` to measure frames with shader time advancing on both sides.
See [the render wait](scripts/godot-ref/render-wait.md) for how this differs from stepping particles.

- Measure, never derive. Put a measurement in the pull request, never in a comparison sheet.
- A report on a rendering change leads with the measurement against Godot: `pnpm ref:diff` on scenes
  with several values for each feature the change touches, before and after. A refactor reports it
  too. An unmoved golden shows only that nothing regressed, so it comes second.
- A rendering change also runs `pnpm ref:diff <scene> --views` on each golden and scene it touches.
  It diffs a 3D scene against Godot at three canvas sizes and at four camera angles, and a 2D scene
  at its project frame. Then the editor camera moves: an orbit and Reset Camera in 3D, a pan, a zoom
  and Fit in 2D. The canvas also resizes. Each result must match a fresh draw byte for byte.
  When a direct open differs after a 3D resize, check both sizes and their signed pixel changes
  against Godot. Only when Godot confirms the history within one channel step may the fresh draw
  reproduce the resize sequence. It must use a new page and freshly restored GPU buffers. Report
  both direct-open differences. A stale frame exits 1, with or without `--max-mean`. A scene that
  draws nothing where the checks start fails them.
- `pnpm test:godot-ref` runs the tests that render through real Godot
  (`scripts/godot-ref/*.engine.test.mjs`). It takes about 6 minutes, and `pnpm test:unit` never
  runs it. Run it after a change to a file the tests read: a module they import, a file of
  `scripts/godot-ref/`, or a fixture they render. The pre-push hook does this on a host that has
  `godot` and `xvfb-run`, and the CI job `Real-Godot reference tests` does it on a pull request.
- Every picture that measures against Godot launches through `launchGodotComparisonBrowser`, so a
  screenshot is the drawing buffer. Never launch one another way. It rasterises on lavapipe, as
  `pnpm ref:godot` does, and fails without `mesa-vulkan-drivers`. A GPU time is no picture: `pnpm
  ref:ours --gpu-time` launches `launchHostVulkanBrowser`, on the GPU `ref:godot --gpu-time` uses.
- A frame cost compares against Godot drawing the same view. `pnpm ref:godot <scene> --gpu-time
  --width <w> --height <h>` prints Godot's GPU time for the frame and each pass, on the host GPU,
  through the previewer's camera. Give it the canvas size from `textscene.profile()`. A 2D scene
  draws the previewer's 2D canvas at zoom 1 on the origin and lays out against the project viewport,
  as `pnpm ref:ours <scene> --2d --gpu-time` times ours on the same host GPU. It refuses
  `--mode in-game`, an OpenGL driver, `--probe`, and `--mode 2d-root` at a size other than the
  project viewport. `ref:ours --gpu-time` refuses `--probe` and `--out`.
- `--particles <seconds>` advances every CPUParticles and GPUParticles emitter, on top of its
  authored `preprocess`. The harness never picks the instant. Pass it yourself. For a comparison sheet,
  `SHEET-STANDARD.md` names it. `--particles settle` draws each emitter at the instant the previewer
  draws it.
- `--debug-collisions` runs the game with collision debugging, as the editor's "Visible Collision Shapes"
  does. A 2D joint then draws its marker and a collision shape its outline and its fill. Without it a game draws neither.
  `pnpm ref:diff <scenes> --collisions` and `pnpm ref:ours <scene> --collisions` show them on both sides.
- `--mode 2d-root` measures a root-only setting. Add a new one to
  `ROOT_ONLY_VIEWPORT_PROPERTIES` in `scripts/godot-ref/run.mjs`.
- `--mode in-game` renders the scene as the game starts it: the scene is the root window's own scene, with the
  project's window size, stretch, default environment and clear colour, and the scene's own cameras. It adds
  no camera and no preview lighting, and removes every script and autoload. It refuses
  `--scene-camera`, `--no-previews`, `--camera`, `--look-at`, `--frame`, `--fov`, `--emit-bounds`, `--width`
  and `--height`. `pnpm ref:diff <scenes> --mode in-game` pairs it with our In-game mode at the same window.
- A 1/255 gap on a channel whose value × 255 is fractional is not a parity defect. The driver
  rounds it: Godot clears `Color(0.3)` (76.5) to 76 under vulkan and to 77 under opengl3
  (measured, `run.engine.test.mjs`). Compare `--rendering-driver opengl3` with the default vulkan before
  you believe one.
- A 1/255 split on a sampled sRGB 8-bit texture is lavapipe's polynomial decode, not a parity
  defect. See "Why a sampled sRGB texture can read one step off in Godot" in
  `docs/comparison/README.md`.

## Vertical slices

A node type lives in `packages/textscene-core/src/nodes/<category>/<type>/`: `parser.ts`,
`linterParser.ts`, `linter.ts`, `Component.tsx`,
`types.ts`, `comparison.md` (format in `scripts/compare-docs/SHEET-STANDARD.md`) and
co-located `*.test.ts(x)`. It has three entry points:

- `index.ts`: the parser, wired into `src/parser/TscnParser.ts`.
- `index.linter.ts`: validators and rules, wired into `src/linter/index.ts`. It never
  imports `Component.tsx`.
- `index.r3f.ts`: the only importer of `./Component`, wired into `src/r3f/nodes/index.ts`.

Slices register themselves on import. Never edit a central file beyond its aggregation
imports.

Scaffold a node type with `pnpm new:node <TypeName> <category-dir> --intent
<draws|transform-only|pending> [--base node3d|node2d|node|control] [--linter]`. It creates the
`unit-*.tscn` fixture. `--intent` sets the slice shape, the render registration and the sheet
status:

- `draws`: its own types, parser and Component. Status `unreviewed`.
- `transform-only`: the base under `renderIntent: 'transform-only'`. Status `linter-only`.
- `pending`: the base under `renderIntent: 'pending'`. A `--base control` slice takes only
  `pending`, and it does not mount the base. Status `unimplemented`. Its Godot effect, an own
  visual or a drive of other nodes, is missing (ADR-0045).

Never drop a registration to mark a type undrawn.

With `--linter`, a slice that reuses a parser gets a line in `UNSWEPT_SLICES`
(`linter/testing/propertyGrammarParityUnswept.ts`), and so does a `--tier`. Delete the line when
the slice gets a parser of its own.

The Godot parent comes from ClassDB (`pnpm nodes:base-types`), never by hand. A class the
pinned ClassDB lacks goes in the `UNCATALOGUED` table of `godot/classdb/nodeBaseTypes.ts`, with the
reason.

A **Resource slice** (ADR-0031) lives in `packages/textscene-core/src/resources/<category>/<type>/`:

- `index.ts`: THREE-free registration through `registerResourceSlice`, wired into
  `resources/sliceRegistrations.ts`.
- `decode.ts`: a pure `decode<Type>` from property bag to typed Data.
- `build.ts`: only where THREE construction exists.
- `types.ts` and co-located tests, a registration test included.

## Linter

The linter's subject is every valid current-format `.tscn`, not the subset this previewer
renders. A property earns a validator because Godot serialises it.

### Bound tiers

Ground every bound in the engine source and cite its `file:line` beside it. GLOSSARY.md
(**Severity**) and ADR-0032 define the tiers.

- **error**: the setter refuses or alters the value.
- **warning**: the value is outside the property's UI hint. An open end (`,or_greater`,
  `,or_less`) never warns.
- **nothing**: `PROPERTY_HINT_NONE`, both ends open, or a bound only in the class reference.

Also:

- A `p_flags & MASK` setter uses `maskedBitField`, not a min/max.
- Every float validator accepts `inf`, `-inf`, `inf_neg` and `nan`, unless the setter
  refuses them. Declare that as `{ finite: 'file:line' }`.
- An advisory condition is a warning, not an error.

### Validator markers

Every validator carries one marker. The `v` DSL sets it. A hand-rolled validator declares it.

- `formatOnly`: it rejects only values that never reach the property.
  `formatOnlyCorpus.ledger.test.mjs` runs it over Godot's stored literals. Add a missing literal to
  `formatOnlyCorpus.data.mjs` with its `variant_parser.cpp` cite.
- `grounding`: it rejects a value the setter receives and names the `file:line`.
- `intSlot`: it reads an INT slot. It cites `variant.h:360-377` and records the slot's `width`.

Every `RangeThreshold` carries a `cite`.

### Properties

- Before you call a class empty, grep `ADD_PROPERTY`, `PropertyListHelper`/`register_property`,
  `ADD_ARRAY_COUNT`, any `_set`/`_get`/property-list override and the literal key prefix.
- Read the getter of every array or dictionary property. A `TypedArray<T>` getter serialises
  as `Array[T]([…])`.

### Rule arms

A rule declares each diagnostic it reports as a **Rule arm** (`linter/ruleArms.ts`). `check`
reports only through `reportArm` or `armDiagnostic`, and `emits` is `armEmits(arms)`. Declare
an arm with `groundedArm(ruleName, grounding)`. Only an `engine` arm writes its tier.

## Conventions

- `packages/textscene-core/src/godot/` holds engine facts and imports nothing. Look there
  before you declare an engine constant or regex in a slice. Put a new one there, in the group
  for the engine area it ports (ARCHITECTURE.md lists them). A group has no `index.ts`. Import a
  fact from its file. `godot/index.ts` serves only the `./godot` package export, so it re-exports
  only what a package outside core imports.
- A Godot enum lives in `godot/` once, as an `as const` object, with its Godot cite. Write its
  type as `EnumValue<typeof Name>`. Never copy its values into a slice, and never re-export a
  `godot/` name: `engineFactRoutes.test.ts` fails both. When its member names are the labels a
  validator prints, its label table is `enumNamesByValue(<Enum>)`, named `<CLASS>_<ENUM>_NAMES`.
- Web tests run under happy-dom, so never assert rendered geometry. Read a `.module.css`
  source through `import.meta.dirname`, never `process.cwd()`.
- `useResource.ts` clones a cached Object3D per consumer. Assert identity only for textures
  and materials, or `.source` identity where a consumer clones to retag the colour space.
- Write a happy, an error and an edge test per public method, co-located. Prefix an unused
  parameter with `_`. `pnpm exports:check` fails a new export under a package's `src/` that
  fewer than three test cases beside it call. It checks a function, a class, and a constant that
  `perObject`, `firstWith`, `lastWith`, `firstIndexWith`, `memo` or `forwardRef` builds, called bare
  or as `React.memo`. A call outside a case, as in a `beforeAll`, counts for each later case of its
  file, so check that those cases test the export. List an export that a package test covers through
  its entry point in `scripts/exports/exportsTestedElsewhere.mjs`, with the reason.
- Assert a diagnostic's tier with `toBeAtTier` or a `tierLists.ts` helper, never
  `expect(d.severity)`.
- Keep the web previewer and the VS Code extension at parity through the shared core.
- Reference a shared dependency from the pnpm catalog as `"catalog:"`.
- Log with `logger.info` and a `[Category]` prefix in core. Keep `error` and `warn` for real
  problems.
- Write a comment to the rules in Comments below.
- Change the generator, never the text of a generated file or a `lint:begin` section.

### Comments

These rules win over the comment length and the module opening of `.claude/rules/clean-code-rules.md`
in this repository. `pnpm comments:check` fails on a comment the change adds or changes that breaks
one of the first four. A line that adds only a JSDoc tag, such as `@perFrame`, does not change a comment. It also reads
each changed file whole: a comment that names a declaration the change removed fails, and so does a
`@param` that names no parameter of its function. CI, the push and the commit run it. Any other
comment no change touches stands until one does.

- Write a comment in one line of at most 110 columns, and only for what the code cannot say: why it
  is so, or where it departs from Godot.
- Write no comment above the first code of a file. The file name and its exports say what it holds.
  A design reason goes in its ADR.
- Write no issue or PR number. Git holds the history.
- Cite Godot, or a library it ships such as FreeType or HarfBuzz, as a bare reference, such as
  `label.cpp:272`. Do not retell what the cited code does there.
  A cite may name the Godot function in backticks, and holds no other prose. Ported behaviour and a
  setter fact keep their cite. The name of the code states the fact, and the bare cite stands on the
  line above it. A departure from Godot goes in a comment of its own. A cite of a project Godot does
  not ship may keep the note that explains it, when the project's name opens the cite in one clause,
  as in `Mesa lp_bld_sample.c:948`.
- State what is true now. "Previously", "moved from" and "no longer" go in the commit message.
- Repeat no name or type that the code states.

The check leaves out what a tool reads: tag lines (`@param`, `@returns`, `@canonical`), directives
(`eslint-disable`, `@ts-expect-error`), a licence and a generated file.

### One canonical helper for each job

Each job has one helper. Use it, and extend it when it falls short. Never write a second copy
beside it. `pnpm canonical` prints every helper in the `src/` of each package and in `scripts/`,
with its job and its path, one job a line, so `pnpm -s canonical | grep -i <word>` finds one.
When you write a new shared helper, put a `@canonical <job>` tag in its doc comment. The lines after
the tag are its note. `pnpm exports:check` fails a new camelCase function export that files in two
or more folders import without the tag, and a new function whose body is a renamed copy of a
canonical helper.
