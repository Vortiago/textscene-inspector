---
type: ShaderGlobalsOverride
category: Other
status: unreviewed
fixture: shader-globals/unit-shader-globals.tscn
image: unit-shader-globals
renders_as: nothing of its own, every material that reads an overridden global reads the override
---

# ShaderGlobalsOverride

Overrides the project's global shader parameters while it stays in the tree. The first ShaderGlobalsOverride in tree order is the active one. Its `params/<name>` values replace the project's values for every material that reads those globals. A name the project does not declare, or a NIL value, overrides nothing. A texture global reads the override's texture, then the project's. Its children show as under a plain Node.

## Linting

<!-- lint:begin ShaderGlobalsOverride -->
Strict parsing format-checks these `ShaderGlobalsOverride` properties, plus 10 inherited from Node. A malformed value is always an **error**; a value that is merely outside a bound is an error only where Godot's setter refuses it, and a **warning** where only the property's inspector hint states the bound (ADR-0032).

| Property | Accepts | Out of range |
| --- | --- | --- |
| `params/*` | any Variant — the type lives in project.godot, not the .tscn |  |

| Rule | Reports | Severity |
| --- | --- | --- |
| `binary-resource-reference` (all nodes) | `binary-resource-reference` | info |
| `valid-shaderglobalsoverride-properties` | `shaderglobalsoverride-multiple-in-scene` | warning |
<!-- lint:end -->

`parser.ts` reads each `params/<name>` key as a Variant. The project's `[shader_globals]` section gives each name its type, so the same text overrides a colour, a vector or a sampler.
