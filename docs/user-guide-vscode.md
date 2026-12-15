# VS Code extension user guide

The TextScene Inspector VS Code extension shows a live 3D or 2D preview of a Godot `.tscn` file beside its text. The [extension README](../apps/textscene-vscode/README.md) shows it in pictures.

## Open the preview

1. Open your Godot project folder or a subfolder of it.
2. Open a `.tscn` file.
3. Run **TextScene: Open Preview to the Side**, or press <kbd>Ctrl+K V</kbd> (<kbd>Cmd+K V</kbd> on macOS).

Each `.tscn` file can have its own preview. The preview resolves `res://` paths and bounds resource reads by the nearest `project.godot` directory, even when it is above the opened folder. For a loose scene, `res://` starts in the scene's own folder.

## Use the preview

- The viewport uses Godot's editor controls. Press <kbd>?</kbd> in the viewport for the full list.
- Click a node in the tree or the viewport to see its properties in the **Inspector** tab.
- Double-click a node in the tree to jump to its line in the source.
- Click **Copy node path** beside the Inspector's **Path** to copy the node's path from the scene root, as Godot's **Copy Node Path** writes it. The root copies as `.`.
- Use the **3D/2D** switch for Control and Node2D scenes.
- Choose **Preview quality** (**Quality** in a narrow tab) to lower resolution or disable effects locally. Click **↺** to restore the scene settings. **Display → Performance** shows frame times.
- A mesh whose texture is missing renders magenta. The **Resources** tab lists the missing path.
- Save the scene or a dependency inside the workspace to hot-reload the preview in place. For a dependency outside the workspace, refocus VS Code and reopen the preview to load the current bytes.

## Editor features

- **Problems panel:** the linter checks each open `.tscn` file. [Project checks](project-checks.md) gives the `res://` root, the glTF checks and when an open scene is checked again.
- **Copy Node Path:** run **TextScene: Copy Node Path** from the editor menu or the Command Palette. It copies the path of the `[node]` section that holds the cursor, as Godot's **Copy Node Path** writes it.
- **Outline:** the scene tree of the file. Click an entry to jump to its line.
- **`res://` links:** Ctrl-click (Cmd-click on macOS) a path to open the file.
- **Go to Definition** on `SubResource("id")` and `ExtResource("id")` goes to the heading that declares the id. On a node path in `parent=`, `from=` or `to=`, it goes to the `[node]` heading that the path names.
- **Find All References** on a `res://` path lists every place that names the same path in a `.tscn` or `.tres` file under the same `res://` root. It matches the whole path in a heading, a value, a comment or prose, and it counts the unsaved text of an open file. It reads the path text only: an `ext_resource` whose `uid=` names the file but whose `path=` is stale is not found.
- **Hover:** shows a class's base chain and a link to its reference page. On a property, it shows the type, the declaring class and the accepted values. On a resource id, it shows the declaration.
- **Completion:** node and resource classes, property names, enum values, resource ids and `res://` paths. Completion marks a deprecated property name.
- **Quick fixes:** rename a deprecated property name, or repair a typo in a property name or a class name.
- **Folding and document highlights:** fold each node and resource body, and highlight every use of a resource id or of a node, including its `parent=`, `from=` and `to=` paths.
- **Agent tools:** a coding agent in chat can lint a scene, read its node tree, open its preview, list its missing resources and, from VS Code 1.106, capture its preview as a PNG. The tools read an open scene's editor text, unsaved edits included. Turn them off with `textscene.agentTools.enabled`.

To change the settings, search for `textscene` in the Settings editor.

The [`tscn-lsp` language server](../apps/textscene-lsp/README.md) gives Neovim, Helix, Zed and other editors the same language features.
