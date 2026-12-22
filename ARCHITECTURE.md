# Architecture

TextScene Inspector is one core library, `@textscene/core`, with four thin hosts: the web
previewer, the VS Code extension, the `tscn-lsp` server and the `tscn-lint` CLI. The core parses,
lints and renders `.tscn` text, and answers editor requests about it, such as hover and
completion. A host supplies files and a place to draw or edit.

- [GLOSSARY.md](./GLOSSARY.md) defines the terms. Use them exactly.
- [docs/adr/](./docs/adr/) records each decision. ADR-0001 and ADR-0002 set the slice and
  registry design. ADR numbers 0032, 0033 and 0042 each name two files, so cite those by
  filename.

## Packages

| Package | Does | Built with |
| --- | --- | --- |
| `packages/textscene-core` | Parser, linter, renderer, preview shell | tsc |
| `packages/textscene-utils` | The helpers core and the preview shell share: the logger, the external store, the scene read hooks. Private | tsc |
| `apps/textscene-web` | Web previewer and the Source pane (ADR-0020) | Vite |
| `apps/textscene-vscode` | VS Code extension: preview webview and language features | esbuild |
| `apps/textscene-lsp` | `tscn-lsp` language server for any LSP client | esbuild |
| `apps/textscene-linter` | `tscn-lint` CLI | esbuild |
| `apps/textscene-tscn` | `@textscene/tscn`: core's parser as one npm bundle | esbuild |
| `apps/textscene-renderer` | `@textscene/renderer`: core's renderer as one npm bundle, with React and three.js as peers | esbuild |
| `apps/textscene-three-godot-shaders` | `@textscene/three-godot-shaders`: core's shader module as one npm bundle, with three.js as its only peer | esbuild |

Stack: TypeScript (strict), React and react-three-fiber over three.js, Vitest. The
`pnpm-workspace.yaml` catalog holds every shared dependency version.

| Core directory | Holds |
| --- | --- |
| `parser/` | The lenient parser and the scanning loop both parsers share |
| `linter/` | The strict parser, the rule and validator registries, the `Linter` |
| `core/` | `SceneGraph`, `NodeRegistry` and the registry factory |
| `godot/` | Engine facts: constants and pure functions. It imports nothing. |
| `languageFeatures/` | Hover, completion, quick fixes, folding, document highlights and `res://` references over the scanning loop |
| `nodes/` | One vertical slice per Godot node type |
| `resources/` | The resource loader, and one slice per resource type |
| `r3f/` | The renderer, the 2D canvas, the Control canvas, the preview shell |
| `shaders/` | The **Shader module**: Godot's shaders for a three.js renderer, with no React (ADR-0072) |

`godot/` groups its files by the engine area they port, named for that area's directory in Godot's
source, and a file's cites name its area. A file whose facts port from two areas splits into one
file per area. A class default, and what the class's setters store, sits with its class under
`scene/`: `scene/light.ts` holds every Light3D default, keyed by light type where the types differ.
An enum or value the renderer branches on sits under `rendering/`, beside the code that reads it,
even when its class lives in `scene/`. So `scene/` imports from `rendering/`, and `rendering/` does
not import from `scene/`. `noDependencies.test.ts` checks that direction.

A test sits beside its file. Core imports each fact from its file under a group. The root keeps
`noDependencies.test.ts`, `engineFactRoutes.test.ts` and `index.ts`, the package's `./godot` export,
which re-exports only what a package outside core imports.

Each Godot enum is declared once, as an `as const` object. Its type is `EnumValue<typeof Name>`,
because a type alias with the object's name fails the `no-redeclare` lint rule. A table of
labels for one enum ends in `_NAMES` and starts with its Godot class.

| `godot/` group | Ports from Godot's |
| --- | --- |
| `math/` | `core/math`: vectors, bases, transforms, rectangles, AABBs, colours |
| `variant/` | `core/variant`: the Variant parser, types, conversions, integers |
| `string/` | `core/string`: strings, `StringName`, `NodePath` |
| `classdb/` | `core/object`: ClassDB captures, base types, property hints, deprecated aliases |
| `scene/` | `scene/`: `PackedScene`, nodes and resources with their class defaults and setters, animation, particles, CSG, the default theme |
| `project/` | `core/config`, `core/io` and the editor's file system: `project.godot`, the editor scan, the preview yield, resource formats, `Image` |
| `editors/` | `editor/settings` and `editor/plugins`: editor settings, gizmo plugins, the 2D and 3D editors |
| `import/` | `modules/gltf` and `editor/import`: glTF and scene import |
| `text/` | `servers/text`, `modules/text_server_adv` and `text_server_fb`: the text server |
| `audio/` | `servers/audio`: the audio server |
| `rendering/` | `servers/rendering`: viewport, texture views, culling, fades, passes, byte quantisation |
| `rendering/materials/` | The material shaders: UVs, diffuse, specular and billboard modes, DFG, blend attachments, alpha, alpha antialiasing, texture filters |
| `rendering/lights/` | Light shading and shadows: LTC, shadow atlases, the area light atlas, soft-shadow kernels |
| `rendering/environment/` | Fog, sky reflection, reflection probes, tone mapping, glow |
| `testing/` | Test helpers for the files above |

## The pipelines

```mermaid
flowchart LR
  TSCN[".tscn text"] --> LP["Lenient parser"]
  LP --> SG["SceneGraph"]
  SG --> ND["NodeDispatcher"]
  ND --> COMP["Node components"]
  COMP --> CANVAS["three.js canvas"]
  COMP <-->|"useResource"| RL["Resource loader"]
  RL <--> HOST["Host files<br/>web: fetch · VS Code: bridge"]

  TSCN --> SP["Strict parser"]
  SP --> LINT["Linter"]
  LINT --> DIAG["Diagnostics"]

  TSCN --> LANG["Language-feature engine"]
  LANG --> HOVER["Hover · completion · fixes · folds"]
```

**Render.** `NodeDispatcher` walks the lenient parser's `SceneGraph` and renders each node's
registered component.

**Lint.** The strict parser reports each syntax and format error with its line, and the
`Linter` runs the semantic rules: a lint rule on each node of its type, and a resource rule on each
resource section of its type. This path imports no React and no three.js, so the CLI and
the VS Code extension host bundle it alone.

**Language features.** `languageFeatures/` (`createLanguageDocument`) parses the text through
the same scanning loop with a `ParseObserver`, seats the `[node]` headings as the parsers do
(`seatScene`), then answers hover, completion, quick fixes, folding, document highlights, go to
definition, the references of a `res://` path and the outline. It reads the same `godot/` ClassDB captures and the same
deprecated-alias table as the linter, so each engine fact has one source in `godot/`. It imports
no React and no three.js, and every result is host-neutral with zero-based ranges (ADR-0049).

**Cross-file lint.** `Linter.lint` reads only the scene. A `LintSession` (`Linter.session()`)
also reads the used `.glb` and `.gltf` files through the host's `ResourceProvider`. It reports
a glTF extension that Godot's importer does not support:

- A use that fails the load of its file (a sub-resource, a `.tres` body, a `binds=` or the
  root node heading) is an error only when no code in the project can register a
  `GLTFDocumentExtension`. Otherwise it is a warning (`linter/usedExtResources.ts`, ADR-0043).
- A use only in other node headings and node bodies leaves the scene loadable, and warns.

`session.lint` returns `now`, from the reads it keeps, and `later`, the full list after new
reads. `later` is null when no read is necessary, and resolves to null when a newer lint
overtakes it. `Linter.lintComplete` gives the full list in one answer. `OpenDocumentLints`
(`linter/OpenDocumentLints.ts`) is the one lint loop of the open documents of the VS Code
extension and the `tscn-lsp` server: one session for each document, the debounce, both publishes,
and a new lint of each document whose last lint read a changed file. The `Linter` keeps
each read under the provider's `stamp` (`linter/stampedReads.ts`). `ResRoots`
(`resources/resRoots.ts`) owns root resolution and caching for the CLI, the `tscn-lsp` server,
and the VS Code extension, including its preview. The CLI and server use the `node:fs` adapter
in `resources/diskProject.ts`. VS Code uses `workspace.fs` through the adapter in
`apps/textscene-vscode/src/resRoots/`. The root walk through either adapter looks for the nearest `project.godot` up to
the filesystem root. The workspace bounds the loose-scene fallback, which uses the scene's own
directory. The CLI's workspace is its working directory. A scene outside all projects and the
workspace has no provider for cross-file linting. The web previewer uses its corpus root.

## Vertical slices and registries

Each node type is one folder, `nodes/<category>/<type>/`. AGENTS.md lists its files. A slice
registers itself on import through three entry points, each into one registry keyed by the
Godot type name (ADR-0002):

| Entry point | Registry |
| --- | --- |
| `index.ts` | `NodeRegistry`: parser and formatter |
| `index.linter.ts` | The rule and validator registries |
| `index.r3f.ts` | `NodeComponentRegistry`: React component |

- Only `index.r3f.ts` imports `Component.tsx`, so the linter imports each slice without React.
- `parser/TscnParser.ts`, `linter/index.ts` and `r3f/nodes/index.ts` import every slice's
  entry point. A new type changes no other central file.
- A type with no component renders `GenericNodeFallback`, an invisible group (ADR-0008).
- Control nodes have a fourth registry, `controlComponentRegistry`, for their canvas painters.

Resource types use the same pattern under `resources/<category>/<type>/` (ADR-0031).

## Two parsers, one loop

`parser/TscnParserCore.ts` is the only scanning loop. It takes an optional `ParseObserver`.

| Parser | Used by | Behaviour |
| --- | --- | --- |
| `TscnParser` (lenient) | The renderer | Runs the bare loop. Recovers from errors. |
| `StrictTscnParser` | The linter, the VS Code language features | Adds an observer that records every error and runs the property validators |

The observer only adds, so the render is the same with or without it. The lenient
`NodeCreator` builds a `TscnNode` with typed values in `properties`. The strict one builds a
`RawNode`, the **Raw view**, with no `properties`. Both store the raw strings in `rawProperties`,
so shared code reads that field. A **Lint rule** sees only the Raw view, so the compiler refuses
a `properties` read. The core returns each `[node]` heading beside the scene. The lenient parser
logs the headings the tree could not place. The strict parser builds the **Heading facts** from the
headings (`linter/placementFacts.ts`) and from its observer (`linter/strictObserver/`), and
only its `StrictScene` carries them.
The strict parser also returns `SourceLines`, which puts each diagnostic on its line.

## Rendering

- **Scene tree.** `TscnCanvas` mounts the R3F `<Canvas>`. Each node gets its own `<group>`.
- **Parent space.** A node follows its parent's transform only where Godot does
  (`godot/scene/parentSpace.ts`). Any other node attaches to the world root (`ParentSpaceScope`).
- **Modes and helpers.** The `mode` of `TscnCanvas` picks the 3D canvas, `Canvas2DStage` or the game view, and its
  `show` the editor helpers they draw (ADR-0006).
- **Canvas renderer.** Both canvases take one set of `<Canvas>` props and mount one
  `CanvasRendererScope`, which installs the shadow pass and runs the per-frame services
  (`r3f/canvasRenderer/`).
- **2D draw order.** One sort key for every canvas item becomes `renderOrder`
  (`canvasPaintOrder.ts`, ADR-0036).
- **Control nodes.** They draw natively in the canvas, with no DOM (ADR-0037). Text follows
  ADR-0069.
- **2D lights.** `r3f/lighting2d/` ports Godot's canvas light shader (ADR-0030, ADR-0066).
- **Viewport description.** What a viewport gives each render: the root's from the project settings,
  a SubViewport's from its properties (`r3f/viewportRender/`, ADR-0078).
- **World render.** Every world draw runs in `drawWorld`, and an observer reads the render under way
  from `renderUnderWay()` (`r3f/viewportRender/worldRender.ts`, ADR-0078).
- **Offscreen passes.** One orchestrator runs them in dependency order
  (`ViewportPassRegistryContext.tsx`).
- **Shadows.** `<SceneShadowFitter>` fits each declared shadow
  (`r3f/directionalShadow/directionalShadow.md`, `r3f/positionalShadow/positionalShadow.md`).
- **Baked lightmaps.** Each LightmapGI registers its bake with `r3f/lightmap/`, and a lit surface
  of a node it names reads the **Lightmap atlas** through UV2 (ADR-0054).
- **Program edits.** The previewer's own programs (2D canvas, Control painters, editor gizmos, atlas
  depths) splice GLSL into three's chunks at string anchors. `r3f/programEdit/chunkPatch.ts` applies
  every splice and throws on a missed anchor (ADR-0055). Every Godot surface draws translated.
- **Frame profile.** The Display menu's Performance toggle times each render step on the CPU and
  the GPU and counts its draw calls, and the overlay shows the result (`r3f/frameProfile/`,
  ADR-0053). `pnpm test:perf` holds the counts of a set of scenes to their work budget.
- **Software WebGL.** Each canvas reads its renderer's name, and the top bar shows "Software WebGL"
  while the browser draws WebGL on the CPU (`r3f/softwareRendering/`).

**Axis conventions.** Convert each axis where Godot data becomes a three.js object, never in a
parser:

- Texture V: Godot's origin is the top. Each consumer mirrors `v → 1 - v`.
  `unit-arraymesh-uv.tscn` pins it.
- Triangle winding: Godot is clockwise. `meshes/godotSurface.ts` reverses each triangle.
- 2D Y: Godot's Y grows down. `r3f/node2dTransform.ts` negates it.

## Resource loading

A component never waits for a file. It re-renders when the file arrives.

```mermaid
flowchart TD
  COMP["Component"] -->|"useResource(path, type)"| HOOK["useResource<br/>pending · loaded · unavailable"]
  HOOK -->|"request(path)"| PROC["Processor for the type<br/>cache, dedupe, process()"]
  PROC --> FEB["FileEventBus<br/>raw bytes"]
  FEB --> PROV["ResourceProvider<br/>(host)"]
  PROC -->|"loaded / failed"| REB["ResourceEventBus"]
  REB --> HOOK
  HOOK -. "unavailable" .-> MISS["Resources tab"]
  MISS -. "user uploads the file" .-> PROC
```

| Layer | Job |
| --- | --- |
| `ResourceProvider` | The host's file access |
| `FileEventBus` | Fetches, caches and dedupes bytes |
| Processor | One per resource type. Turns bytes into a cached resource. |
| `ResourceEventBus` | Typed events: `requested`, `loading`, `loaded`, `failed`, `invalidated` |
| `ResourceLoader` | Owns the processors and the `ExtResource` table |
| `useResource` | The only API a component sees. It never suspends. |

- **Late arrival.** `loader.provideFile(path)` announces every resource built from or reading
  the file as `invalidated`, and each hook loads it again with no remount.
- **Sub-resource paths.** `res://file.tres::SubId` addresses a resource inside a `.tres`.
  Only `resources/subResourcePath.ts` writes `::`.
- **One parse per file.** The `resource` processor parses each `.tres` once. Every other
  processor of Godot text takes a `SectionLoaderFn` (`resources/resourceSection.ts`). It reads
  that cached `ParsedResource` and returns the section an address names, of a type the
  processor accepts.
- **Optional files.** `.import` sidecars, `project.godot` and its override files load through `tryLoad` (ADR-0028).
- **Clones.** A cached Object3D is cloned per consumer. Textures and materials are shared.
- **Materials.** `nodeMaterial` and `useSurfaceMaterial` give every material one path to a
  surface: the reference reads with the `MATERIAL` kind, every texture binds, and the two bags come out. `SurfaceMaterialSlot`
  and the GLB override only install those bags (ADR-0039, ADR-0041).
- **Procedural textures.** One typed registry builds NoiseTexture2D, NoiseTexture3D and padded
  tile atlases (`workers/jobs.ts`). Small first noise images can build synchronously (ADR-0104).
  Shared builds live until the final consumer releases them. A large texture uploads in bands
  (`r3f/tiledUpload/`).

## The preview shell

`TscnPreviewShell` is the Split Dock that the web previewer and the VS Code extension use (ADR-0007). It lives in the
private package `@textscene/previewer` (`packages/textscene-previewer/`), which reads the view only through the renderer
entry (ADR-0092). Each shell mounts its own view, so two previews share no state.

Animation drivers move other nodes' properties (ADR-0011). One transport plays the driver of
the selected node (ADR-0012). Playback starts stopped.

## Hosts

- **VS Code.** The extension host runs the language features as native providers, so they work
  in vscode.dev as well as on the desktop. It also registers agent tools through `vscode.lm`.
  The webview refreshes on save and keeps its camera (ADR-0021).
- **LSP.** The `tscn-lsp` server (`apps/textscene-lsp`) serves the same language features to any
  LSP client over stdio. It uses no VS Code API, and it reads the project from the nearest
  `project.godot`, or from the own directory of a loose scene inside the workspace.
- **Web.** The Source pane renders only a buffer the lenient parser accepts, and lints every
  buffer (ADR-0020).
- **Job workers.** Loaders sharing a worker factory in one page share a bounded pool for
  independent builds. `workers/resourceJobs.ts` loads it on demand. Each worker starts from
  a `blob:` URL of the same embedded script (`packages/textscene-core/src/workers/bundler/`,
  ADR-0042). `workers/jobPolicy.ts` sets the CPU and memory limits. The
  [recording guide](scripts/perf/jobs.md#compare-worker-widths) explains how to measure them.
- **Changed files.** A host's `ResourceProvider.watch` names a file that changed, and every
  scene a mounted view shows loads it again (`resources/createResourcePipeline.ts`).

## Enforced boundaries

A test or a script fails when one of these rules breaks.

| Rule | Enforced by |
| --- | --- |
| The linter and the lenient parser import no React or three.js | `linter/reactFree.test.ts`, an ESLint `no-restricted-imports` rule |
| The language-feature engine and the `tscn-lsp` server import no React or three.js | `languageFeatures/reactFree.test.ts`, an ESLint `no-restricted-imports` rule, `apps/textscene-lsp/src/reactFree.test.ts` |
| `godot/` imports nothing | `noDependencies.test.ts` |
| `packages/textscene-utils` imports no other workspace package | an ESLint `no-restricted-imports` rule |
| `shaders/` imports only three.js, `godot/` and its own files | `shaders/importRule.test.ts`, an ESLint `no-restricted-imports` rule |
| No module outside `godot/` re-exports a `godot/` name, no group has a barrel, and no enum outside `godot/` copies a `godot/` enum | `engineFactRoutes.test.ts` |
| Every slice is wired into its barrels | `barrelCompleteness`, `parserBarrelCompleteness` |
| Core imports each engine fact from its file, and `godot/index.ts` and the root `index.ts` re-export only what a package outside core imports | `packageExports.test.ts` |
| No value export exists for tests alone. An entry point's export counts only when the apps, the dev kit or the scripts import it | `scripts/testOnlyExports.test.mjs` |
| Every registered type has a Godot base chain | `baseChainCompleteness.test.ts` |
| A `pending` registration mounts an **invisible base**, and a `draws` one mounts a component that draws | `NodeComponentRegistry.register`, `NodeComponentRegistry.test.ts`, `sheets.test.mjs` |
| A rule reports only through its declared arms, and derives `emits` from them | the ESLint rule-arm guard, `ruleCoverage.emits.test.ts`, `ruleArms.test.ts` |
| A resource slice has the slice shape | `resourceSliceConformance`, `resourceSliceIsolation` |
| The raw properties agree between parsers | `parser/rawPropertyParity.test.ts` |
| Resource types schedule builds through the loader | ESLint `no-restricted-syntax`, `scripts/eslintJobWorkers.test.mjs` |
| The worker's import closure holds no React, three.js or `.tsx` | `workers/workerClosure.test.ts` |
| Every texture view a component draws goes through the tiled upload | `r3f/tiledUpload/textureViewGuard.test.ts` |
| The VS Code host bundles hold no React or three.js | `scripts/check-bundle-size/hostBundles.mjs` |
| The webview builds as one script, under its budget | `scripts/check-bundle-size/webviewBudget.mjs` |

## Bundle size

The VS Code extension host imports only the React-free core subpaths
(`@textscene/core/parser`, `/linter`, `/godot`, `/languageFeatures`). The root barrel has React
and CSS side effects, and grows the host bundle about four times. The `languageFeatures` subpath
carries the generated ClassDB property tables, which the webview never loads.

The webview builds as one ESM script and one stylesheet (`apps/textscene-vscode/esbuild.config.mjs`,
ADR-0090). `pnpm check:bundle-size` prints the script's size, and fails when the build writes
another script or the script passes its gzipped budget (`scripts/check-bundle-size/budgets.mjs`). The DFG and LTC tables
are stored as residuals of a linear prediction (`tableResiduals.ts`), which gzip packs about three
times tighter than base64.
