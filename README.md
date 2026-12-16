# TextScene Inspector

[![CI](https://github.com/Vortiago/textscene-inspector/actions/workflows/ci.yml/badge.svg?branch=main&event=push)](https://github.com/Vortiago/textscene-inspector/actions/workflows/ci.yml?query=branch%3Amain+event%3Apush)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](./LICENSE)

TextScene Inspector shows a Godot `.tscn` scene in 3D or 2D from its text alone, without Godot. It
also checks the scene for errors, in VS Code, in other editors and on the command line.

**Try it in your browser:** [vortiago.github.io/textscene-inspector](https://vortiago.github.io/textscene-inspector/)

![The VS Code extension shows Godot's isometric dungeon demo beside its .tscn source](./docs/screenshots/vscode/vscode-dungeon.png)

Save the scene, and the preview follows:

![Each save of the box's colour redraws the preview](./docs/screenshots/vscode/vscode-live-edit.gif)

Animations play, skinned meshes included:

![The 3D platformer's enemy plays its walk clip](./docs/screenshots/vscode/vscode-animation.gif)

## Get it

| Tool | What it does | Get it |
| --- | --- | --- |
| [VS Code extension](./apps/textscene-vscode/README.md) | Preview, lint, hover and completion, in desktop VS Code and vscode.dev | [Marketplace](https://marketplace.visualstudio.com/items?itemName=vortiago.textscene-inspector) |
| [Web previewer](./docs/user-guide-web.md) | Preview a scene and its files in the browser, with no install | [Open it](https://vortiago.github.io/textscene-inspector/) |
| [CLI linter](./apps/textscene-linter/README.md) | Check `.tscn` and `.tres` files in a terminal or in CI | `npm install --global @textscene/linter` |
| [Language server](./apps/textscene-lsp/README.md) | The extension's editor features for Neovim, Helix, Zed and others | `npm install --global @textscene/lsp` |
| [Parser](./apps/textscene-tscn/README.md) | Read a `.tscn` file in Node or the browser | `npm install @textscene/tscn` |
| [Renderer](./apps/textscene-renderer/README.md) | Draw a scene in your own React app | `npm install @textscene/renderer` |
| [Shaders](./apps/textscene-three-godot-shaders/README.md) | Run Godot shaders and materials in three.js | `npm install @textscene/three-godot-shaders` |

## How close it is to Godot

All 240 of Godot 4.6.3's instantiable node types are parsed and linted, and most render. Every linter check is grounded in Godot's own source. The
[parity gallery](https://textscene-inspector.pages.dev/parity/index.html) puts each scene beside
Godot's own picture of it, and lists where the two differ.

| Godot 4.6.3 | TextScene Inspector |
| --- | --- |
| ![Godot's 3D platformer demo, drawn by Godot](./docs/comparison/images/complex-3d-platformer-godot.png) | ![The same view, drawn by TextScene Inspector](./docs/comparison/images/complex-3d-platformer-ours.png) |

## What it does not do

- It reads Godot 4 scenes only. It does not support a Godot 3 scene (`format=2`).
- It runs no scripts, GDScript or C#. The preview shows what the `.tscn` file holds, in every
  mode. A scene that builds or moves its nodes from a script looks different in Godot. Godot's
  editor runs `@tool` (GDScript) and `[Tool]` (C#) scripts. The preview does not, so their changes
  do not show here.

## Contribute

```bash
pnpm install
pnpm build
pnpm dev:web   # the web previewer on localhost
```

- [CONTRIBUTING.md](./CONTRIBUTING.md): how to contribute.
- [docs/development.md](./docs/development.md): the build, and every script.
- [ARCHITECTURE.md](./ARCHITECTURE.md): the design.
- [RELEASING.md](./RELEASING.md): how to release.
- [REFERENCES.md](./REFERENCES.md): the Godot and three.js documents this project follows.
- [GitHub issues](https://github.com/Vortiago/textscene-inspector/issues): open work.

The [dev edition](https://textscene-inspector.pages.dev/) holds the test scenes too.

## Licence

MIT
