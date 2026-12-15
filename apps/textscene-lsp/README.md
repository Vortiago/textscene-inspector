# @textscene/lsp

**[TextScene Inspector](https://github.com/Vortiago/textscene-inspector#readme)** ·
[VS Code extension](https://github.com/Vortiago/textscene-inspector/tree/main/apps/textscene-vscode#readme) ·
[linter](https://github.com/Vortiago/textscene-inspector/tree/main/apps/textscene-linter#readme) ·
language server ·
[parser](https://github.com/Vortiago/textscene-inspector/tree/main/apps/textscene-tscn#readme) ·
[renderer](https://github.com/Vortiago/textscene-inspector/tree/main/apps/textscene-renderer#readme) ·
[shaders](https://github.com/Vortiago/textscene-inspector/tree/main/apps/textscene-three-godot-shaders#readme)

`tscn-lsp` is a language server for Godot `.tscn` scenes and `.tres` resources. It gives Neovim,
Helix, Zed and any other Language Server Protocol (LSP) client the editor features of the TextScene
Inspector VS Code extension:

- Diagnostics from the [linter](https://github.com/Vortiago/textscene-inspector/tree/main/apps/textscene-linter#readme).
- Hover on a class, a property or a resource id.
- Completion of classes, properties, enum values, resource ids and `res://` paths.
- Quick fixes, folding, document symbols and document highlights.
- Go to definition, and find all references on a `res://` path.

![A hover on MeshInstance3D shows its base classes and a link to its reference page](https://raw.githubusercontent.com/Vortiago/textscene-inspector/main/docs/screenshots/vscode/vscode-hover.png)

The server resolves `res://` from the nearest `project.godot`, as
[Project checks](https://github.com/Vortiago/textscene-inspector/blob/main/docs/project-checks.md)
describes. It reads the project again when the client reports a changed file, and each time a
document opens. It asks a client that supports it to watch every file in the workspace.

## Install

The server needs Node.js 24 or later.

```bash
npm install --global @textscene/lsp
```

The package installs one command, `tscn-lsp`. A client starts it as a child process and
speaks LSP to it over standard input and output (stdio). The server always uses stdio, so it
accepts a `--stdio` argument and ignores it.

## Client setup

Map the `tscn` language to the `.tscn` and `.tres` extensions. Start `tscn-lsp` for it.

### Neovim

```lua
vim.filetype.add({ extension = { tscn = 'tscn', tres = 'tscn' } })

vim.api.nvim_create_autocmd('FileType', {
  pattern = 'tscn',
  callback = function()
    vim.lsp.start({
      name = 'tscn-lsp',
      cmd = { 'tscn-lsp', '--stdio' },
      root_dir = vim.fs.dirname(vim.fs.find({ 'project.godot' }, { upward = true })[1]),
    })
  end,
})
```

A file outside a Godot project has no `project.godot` above it. When `find` returns
nothing, pass the document's own directory as `root_dir`.

### Helix

In `languages.toml`:

```toml
[[language]]
name = "tscn"
scope = "source.tscn"
file-types = ["tscn", "tres"]
language-servers = ["tscn-lsp"]

[language-server.tscn-lsp]
command = "tscn-lsp"
args = ["--stdio"]
```

### Zed

Zed needs a language extension that maps `.tscn` to a language id. With one installed,
add this to `settings.json`:

```json
{
  "lsp": {
    "tscn-lsp": {
      "binary": { "path": "tscn-lsp", "arguments": ["--stdio"] }
    }
  },
  "languages": {
    "TSCN": {
      "language_servers": ["tscn-lsp"]
    }
  }
}
```

### Any stdio client

Run `tscn-lsp --stdio` as a child process, and speak LSP to it over stdio.

## Library use

The package root also exports the functions that turn the language features of the shared core into
LSP shapes. A host can reuse them without running the server. The core types come with it, and the
protocol types come from the `vscode-languageserver` package the server installs.

```js
import { toLspFoldingRange, toLspHover } from '@textscene/lsp';

const folding = toLspFoldingRange({ startLine: 2, endLine: 7 });
const hover = toLspHover({ markdown: '### A `MeshInstance3D`' });
```

## Licence

MIT. The package ships `LICENSE` and `THIRD-PARTY-NOTICES.md`. The build writes the notices from
the modules it bundles: the Godot Engine MIT notice covers the Godot-derived linter code.
