# Project checks

The linter checks more than the text of a scene when the scene belongs to a Godot project. The CLI
linter (`tscn-lint`), the language server (`tscn-lsp`) and the VS Code extension run the same checks.

## The `res://` root

The linter resolves `res://` from the nearest directory that holds `project.godot`, in the scene's
own directory or above it. A scene outside every Godot project resolves `res://` from its own
directory, when it lies inside the directory the CLI runs from or inside the workspace. Elsewhere the
linter checks the scene alone, so a run never reads a large directory such as `/tmp`.

## glTF extensions

The linter reads each `.glb` and `.gltf` file the scene uses. It reports a file that requires a glTF
extension that Godot's importer does not support.

- Godot fails to load the scene or resource when a sub-resource, a `.tres` `[resource]` body, a
  connection or the root node uses the glTF file. The report is then an error, unless something can
  add support for the extension.
- An editor plugin, an autoload or a GDExtension can add that support. When `project.godot` enables
  an editor plugin or declares an autoload, or a directory the editor scans holds a `.gdextension`
  file, the report is a warning.
- A scene outside every Godot project always gets a warning.
- Where only other nodes use the glTF file, the scene loads without it, and the report is always a
  warning.

The linter reads the `.gdextension` files themselves, so a fresh checkout without `.godot/` gets the
same answer as the editor.

## When the extension checks a scene again

The VS Code extension checks an open scene again when a file it depends on changes:

- A glTF file the scene reads, or `.godot/extension_list.cfg`, changes on disk.
- Someone creates or deletes a `.gdextension` file, a `.gdignore` or a `project.godot`, or changes
  `project.godot`. The extension checks each open scene of that project again.
- Someone deletes or moves a directory. The extension checks again each open scene that read a file
  inside it, and each scene whose project listed a `.gdextension` file inside it.
