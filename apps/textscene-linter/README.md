# @textscene/linter

**[TextScene Inspector](https://github.com/Vortiago/textscene-inspector#readme)** ·
[VS Code extension](https://github.com/Vortiago/textscene-inspector/tree/main/apps/textscene-vscode#readme) ·
linter ·
[language server](https://github.com/Vortiago/textscene-inspector/tree/main/apps/textscene-lsp#readme) ·
[parser](https://github.com/Vortiago/textscene-inspector/tree/main/apps/textscene-tscn#readme) ·
[renderer](https://github.com/Vortiago/textscene-inspector/tree/main/apps/textscene-renderer#readme) ·
[shaders](https://github.com/Vortiago/textscene-inspector/tree/main/apps/textscene-three-godot-shaders#readme)

`tscn-lint` checks Godot `.tscn` scenes and `.tres` resources without a Godot install. It finds
syntax errors, missing resources, broken references, and property values that Godot refuses or
changes. Every check is grounded in Godot's own source
([ADR-0032](https://github.com/Vortiago/textscene-inspector/blob/main/docs/adr/0032-diagnostics-are-grounded-in-the-engine-source.md)).

```console
$ tscn-lint scenes/
✓ scenes/box.tscn
scenes/crate.tscn
  ✖ error [MeshInstance3D:TestNode] Property 'transparency' must be between 0 and 1 (got 5) (format:transparency)
  ⚠ warning [MeshInstance3D:TestNode] Property 'cast_shadow' must be 0-3 (got 99). Valid values: 0=OFF, 1=ON, 2=DOUBLE_SIDED, 3=SHADOWS_ONLY (format:cast_shadow)
```

## Install

Requires Node.js 24 or later.

```bash
npm install --global @textscene/linter
```

Or run it once: `npx @textscene/linter scenes/`

## Use

```bash
tscn-lint scenes/main.tscn            # one file
tscn-lint scenes/*.tscn levels/*.tscn # several files
tscn-lint scenes/                     # every .tscn and .tres file underneath
tscn-lint --no-color scenes/          # no ANSI colours
```

Inside a Godot project, `tscn-lint` resolves `res://` from `project.godot` and also checks the glTF
files a scene uses. [Project checks](https://github.com/Vortiago/textscene-inspector/blob/main/docs/project-checks.md)
gives the rules.

## Output formats

`--format` picks one:

- `text` (default): coloured, one block for each file.
- `json`: one JSON array with one object for each finding:

  ```json
  {
    "file": "scenes/broken.tscn",
    "line": 4,
    "column": 12,
    "severity": "error",
    "rule": "format:transform",
    "message": "Property 'transform' must be Transform3D with 12 numbers like Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0), got: \"Transform3D(invalid, values, here)\"",
    "nodeType": "Node3D",
    "nodeName": "Root"
  }
  ```

  `rule` names the check: `format:<property>` for a refused property value, `strict-parser` for a
  syntax error. `line` and `column` are `null` for a finding about the whole file.
- `github`: GitHub Actions annotations on the diff. It is the default when `$GITHUB_ACTIONS=true`.

Every format writes a control character from a scene, such as ESC, as a visible escape (`\u001b`),
so a scene cannot send a command to your terminal.

## Exit codes

| Code | Meaning |
| --- | --- |
| `0` | No errors. Warnings and info do not fail the run. |
| `1` | An error, or a file that could not be read. |
| `2` | An unknown `--format` value. |

## Library use

The package root exports the run, the formatters and the `res://` roots, so a tool can lint without
a fork of the CLI.

```js
import { collectFileDiagnostics, createDiskResRoots, expandTscnPaths, formatJson } from '@textscene/linter';

const resRoots = createDiskResRoots(process.cwd());
const { exitCode, files } = await collectFileDiagnostics(expandTscnPaths(['scenes/']), resRoots);
console.log(formatJson(files));
process.exitCode = exitCode;
```

## Licence

MIT. The package ships `LICENSE` and `THIRD-PARTY-NOTICES.md`. The build writes the notices from the
modules it bundles: the Godot Engine MIT notice covers the Godot-derived linter code.
