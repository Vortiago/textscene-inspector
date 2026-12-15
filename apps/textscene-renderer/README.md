# @textscene/renderer

**[TextScene Inspector](https://github.com/Vortiago/textscene-inspector#readme)** ·
[VS Code extension](https://github.com/Vortiago/textscene-inspector/tree/main/apps/textscene-vscode#readme) ·
[linter](https://github.com/Vortiago/textscene-inspector/tree/main/apps/textscene-linter#readme) ·
[language server](https://github.com/Vortiago/textscene-inspector/tree/main/apps/textscene-lsp#readme) ·
[parser](https://github.com/Vortiago/textscene-inspector/tree/main/apps/textscene-tscn#readme) ·
renderer ·
[shaders](https://github.com/Vortiago/textscene-inspector/tree/main/apps/textscene-three-godot-shaders#readme)

`@textscene/renderer` draws a Godot `.tscn` scene in the browser, with React and three.js. The
TextScene Inspector VS Code extension and web previewer draw their scenes with it.

| Godot 4.6.3 | `@textscene/renderer` in a browser |
| --- | --- |
| ![Godot's 3D platformer demo, drawn by Godot](https://raw.githubusercontent.com/Vortiago/textscene-inspector/main/docs/comparison/images/complex-3d-platformer-godot.png) | ![The same view, drawn by this package](https://raw.githubusercontent.com/Vortiago/textscene-inspector/main/docs/comparison/images/complex-3d-platformer-ours.png) |

## Install

```bash
npm install @textscene/renderer react react-dom three @react-three/fiber
```

React, three.js and `@react-three/fiber` are peer dependencies, so your app keeps one copy of each.
`package.json` names the supported version range. The renderer patches three.js shaders, so a `three`
version outside that range can draw wrongly.

## Draw a scene

`openScene` opens the text of a scene. `<TscnCanvas>` draws it. `mode="in-game"` draws it as the game
does when it starts.

```tsx
import { TscnCanvas, openScene, type ResourceProvider } from '@textscene/renderer';

// Loads a scene's `res://` files: text for a text file, bytes for any other file, null for a miss.
const provider: ResourceProvider = {
  async loadResource(path) {
    const response = await fetch(`/game/${path.slice('res://'.length)}`);
    if (!response.ok) return null;
    return /\.(tscn|tres|godot)$/.test(path) ? response.text() : response.arrayBuffer();
  },
};

// `source` is the text of a `.tscn` file.
const scene = openScene({ source, provider });

export function GameView() {
  return (
    <div style={{ width: 640, height: 360 }}>
      <TscnCanvas scene={scene} mode="in-game" />
    </div>
  );
}
```

`<TscnCanvas>` fills its parent, so give the parent a size. `mode="3D"` and `mode="2D"` draw the
scene as the Godot editor's 3D and 2D views do, with an orbit camera and the gizmos.

## Guide

The [guide](https://github.com/Vortiago/textscene-inspector/blob/main/apps/textscene-renderer/guide/README.md)
covers the rest:

- Open a scene in a component, and choose the In-game, 3D or 2D mode.
- Change nodes from your code, set the camera and play an animation.
- Know when the scene is whole, read the view's status and list the missing files.
- Mount the view with no React code, and change it after the mount.
- Move the editor camera, learn which node a click picked, and turn the editor helpers on and off.
- Save a PNG from headless Chromium, and load a file again when it changes.
- Look up the full API, and what a strict Content Security Policy must allow.

The renderer is not a 1:1 copy of Godot. Each node type has a
[comparison sheet](https://github.com/Vortiago/textscene-inspector/blob/main/docs/comparison/README.md)
that lists what the renderer supports and where it differs from Godot 4.6.

## Licence

MIT. The package ships `LICENSE` and `THIRD-PARTY-NOTICES.md`. The build writes the notices from the
modules it bundles: the Godot Engine MIT notice covers the Godot code in the renderer, and the notices
file names the other third-party code in the bundle.
