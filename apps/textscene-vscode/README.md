# TextScene Inspector: Godot .tscn preview for VS Code

**[TextScene Inspector](https://github.com/Vortiago/textscene-inspector#readme)** ·
VS Code extension ·
[linter](https://github.com/Vortiago/textscene-inspector/tree/main/apps/textscene-linter#readme) ·
[language server](https://github.com/Vortiago/textscene-inspector/tree/main/apps/textscene-lsp#readme) ·
[parser](https://github.com/Vortiago/textscene-inspector/tree/main/apps/textscene-tscn#readme) ·
[renderer](https://github.com/Vortiago/textscene-inspector/tree/main/apps/textscene-renderer#readme) ·
[shaders](https://github.com/Vortiago/textscene-inspector/tree/main/apps/textscene-three-godot-shaders#readme)

See a Godot `.tscn` scene in 3D or 2D beside its text, without Godot. Works in desktop VS Code and
in vscode.dev.

![The preview of Godot's isometric dungeon demo beside its .tscn source](https://raw.githubusercontent.com/Vortiago/textscene-inspector/main/docs/screenshots/vscode/vscode-dungeon.png)

## Open the preview

1. Open your Godot project folder, or a folder inside it.
2. Open a `.tscn` file.
3. Press <kbd>Ctrl+K V</kbd> (<kbd>Cmd+K V</kbd> on macOS), or run **TextScene: Open Preview to the Side**.

Save the scene, or a file it uses inside the workspace, and the preview draws the change in place:

![Each save of the box's albedo colour redraws the preview](https://raw.githubusercontent.com/Vortiago/textscene-inspector/main/docs/screenshots/vscode/vscode-live-edit.gif)

## Use the preview

- **Move the camera** as in Godot's editor. Press <kbd>?</kbd> in the viewport for the controls.
- **Select a node** in the tree or the viewport to see its properties in the **Inspector** tab.
  Double-click a node in the tree to jump to its line.
- **Play an animation** from the **Animation** tab, skinned glTF meshes included.
- **Switch 3D and 2D** for a Control or Node2D scene.
- **Find missing files:** a mesh whose texture is missing draws magenta, and the **Resources** tab
  lists the path.
- **Lower the quality** with **Preview quality** for a slow machine. **Display → Performance** shows
  the frame times.

![The 3D platformer's enemy plays its walk clip](https://raw.githubusercontent.com/Vortiago/textscene-inspector/main/docs/screenshots/vscode/vscode-animation.gif)

## Edit the scene

The extension checks each open `.tscn` file and lists the problems in the **Problems** panel. Every check is grounded in Godot's own source.

![A refused transparency and an out-of-range cast_shadow in the Problems panel](https://raw.githubusercontent.com/Vortiago/textscene-inspector/main/docs/screenshots/vscode/vscode-problems.png)

- **Hover** on a class, a property or a resource id for its type, its values and a link to Godot's
  reference.
- **Completion** of classes, properties, enum values, resource ids and `res://` paths.
- **Quick fixes** for a deprecated or misspelt property or class name.
- **Go to Definition** on a `SubResource`, an `ExtResource` or a node path, and Ctrl-click on a
  `res://` path to open the file.
- **Find All References** on a `res://` path, across the project.
- **Outline**, folding and highlights for every node and resource.
- **Copy Node Path** for the node at the cursor, as Godot writes it.
- **Agent tools:** a coding agent in chat can lint a scene, read its tree, open its preview and
  capture it as a PNG. Turn them off with `textscene.agentTools.enabled`.

![A hover on MeshInstance3D shows its base classes and a link to its reference page](https://raw.githubusercontent.com/Vortiago/textscene-inspector/main/docs/screenshots/vscode/vscode-hover.png)

The preview and the checks resolve `res://` from the nearest `project.godot`.
[Project checks](https://github.com/Vortiago/textscene-inspector/blob/main/docs/project-checks.md)
gives the rules, the glTF checks included.

To change the settings, search for `textscene` in the Settings editor.

## What it does not do

- It reads Godot 4 scenes only. It does not support a Godot 3 scene (`format=2`).
- It runs no scripts, GDScript or C#. The preview shows what the `.tscn` file holds, in every
  mode. A scene that builds or moves its nodes from a script looks different in Godot. Godot's
  editor runs `@tool` (GDScript) and `[Tool]` (C#) scripts. The preview does not, so their changes
  do not show here.

## More

- Every feature in detail, with its limits: the [user guide](https://github.com/Vortiago/textscene-inspector/blob/main/docs/user-guide-vscode.md).
- What draws, and how close it is to Godot: the [parity gallery](https://textscene-inspector.pages.dev/parity/index.html).
- Other editors: the [`tscn-lsp` language server](https://github.com/Vortiago/textscene-inspector/tree/main/apps/textscene-lsp#readme) gives Neovim, Helix and Zed the same editor features.
- No VS Code: the [web previewer](https://vortiago.github.io/textscene-inspector/).
- Source and issues: [github.com/Vortiago/textscene-inspector](https://github.com/Vortiago/textscene-inspector).
- Licence: [MIT](https://github.com/Vortiago/textscene-inspector/blob/main/LICENSE).
