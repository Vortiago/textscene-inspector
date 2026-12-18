# One language-feature engine, two hosts

- Status: Accepted (2026-10-04).
- Related: ADR-0001 (React-free slice entry points), ADR-0002 (the three registries),
  ADR-0020 (the web Source pane), ADR-0021 (the VS Code preview refresh), ADR-0032 (diagnostics
  are grounded in the engine source).

## Context

The VS Code extension already answered `DocumentSymbol`, `Definition`, `DocumentLink` and
diagnostics as native providers over `@textscene/core`. It had no hover, completion, quick fixes,
folding or document highlights, and other editors had none of it. The extension runs in
vscode.dev as well as on the desktop, through a `browser` bundle and the `test:web` gate.

Two shapes were possible. A language server process carries every feature to every editor, but
vscode.dev cannot spawn one. A separate language-feature engine in each host would copy Godot's
property tables, hints and deprecated aliases, and the copies would drift.

## Decision

**One React- and THREE-free engine, `@textscene/core/languageFeatures`, over two hosts.**

- The language-feature engine parses the text through the scanning loop with a `ParseObserver` and
  answers `hoverAt`, `completionsAt`, `codeActions`, `foldingRanges`, `documentHighlights`,
  `documentSymbols`, `definitionRangeAt`, `resPathAt`, `resPathOccurrences` and
  `resPathReferencesAt`. Every result is host-neutral with zero-based ranges, the convention LSP and the VS Code API share, so a host
  adapts no position. A host maps each result to its own types and adds no feature logic.
- The language-feature engine reads a resource reference through `godot/variant/resourceRef.ts`, as the
  linter and the renderer do. So the old integer form `ExtResource(1)` resolves in every host.
- The language-feature engine reads the same `godot/` ClassDB captures, base-type tables and
  deprecated-alias table as the linter. `pnpm nodes:base-types` generates the per-class property
  tables beside the base types.
- The VS Code extension registers **native providers** over the language-feature engine. This keeps
  the desktop and vscode.dev paths identical, and needs no server process.
- The `tscn-lsp` server (`apps/textscene-lsp`, package `@textscene/lsp`) serves the same
  language-feature engine to any LSP client over stdio. It reads the project from the nearest
  `project.godot`, and it imports no VS Code API.
- `ResRoots` (`resources/resRoots.ts`) owns each document's **res root** and its cached filesystem
  answers across the VS Code extension, the `tscn-lsp` server and the `tscn-lint` CLI. The server and
  CLI use `createDiskResRoots` in `resources/diskProject.ts` over `node:fs`. VS Code, including its
  preview, uses `workspace.fs` through its adapter in `apps/textscene-vscode/src/resRoots/`.
  For either adapter the walk goes up to the filesystem root in search of the nearest
  `project.godot`. A loose scene can use its own directory as the fallback when it sits inside the
  workspace. The CLI uses its working directory as the workspace. VS Code invalidates cached roots
  on workspace file creation and deletion. Window focus refreshes cached answers for directories
  above the workspace.
- `OpenDocumentLints` (`linter/OpenDocumentLints.ts`) is the one lint loop of the open documents
  in both hosts. It owns the debounce, the two publishes of a lint (the file's own diagnostics at
  once, the full list after the cross-file read), the guard for a result an edit has overtaken,
  the rule to publish only a changed list, and which open documents a changed file touches. Each
  host adapts it to its own diagnostic list and its own view of a **res root**.
- The VS Code preview reads resources inside the scene's `res://` root, including resources in
  a Godot project above the opened folder. Relative resource paths resolve from the scene's
  directory and use the project root as their bound. For a loose scene, the workspace folder is
  the bound on relative paths. Hot reload observes files inside the workspace. Reopening the preview after refocus
  reads current bytes for dependencies outside the workspace.
- The extension's **agent tools** (`vscode.lm`) are extension-only: lint a scene, read its node
  tree, open its preview, list its missing resources, and capture the preview as a PNG. They
  call the same linter, parsers and viewport capture. The capture tool needs the image part of a
  tool result, stable from VS Code 1.106, so the extension registers it only where VS Code has
  that part.

Path completion asks its host for `listPaths` only when the cursor is inside a `res://` value.
Both adapters' listings follow the Godot editor's scan rules: no dot-named directory, no nested project and no
`.gdignore` directory.

The reference search (`resPathReferencesAt`) takes the same `listPaths`, an `openText` and a
`readFile` callback, and an `isCancelled` check. The engine owns the matching and the order of the
reads: it reads the text of an open editor first, because a range from the file on disk lands on the
wrong line in the editor, and it reads no further file once the client cancels. A host only lists the
project, reads one file, and maps each match to its own location.

## Considered Options

- **The extension as an LSP client** (`vscode-languageserver-node`): rejected. vscode.dev cannot
  spawn a server process, so the browser build would need a worker-based server or lose the
  features. Native providers keep one code path for both.
- **The `tscn-lsp` server only**: rejected. It leaves desktop VS Code with a process to manage and
  no benefit over the native API.
- **A language-feature engine per host**: rejected. The ClassDB property tables, the hint strings
  and the deprecated aliases are engine facts, and two copies drift.
- **The language features in the server only, and agent tools only in the extension**: rejected.
  Hover, completion, quick fixes, folding and document highlights are editor features, not chat
  features.
