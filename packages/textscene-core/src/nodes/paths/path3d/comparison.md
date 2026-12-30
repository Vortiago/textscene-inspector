---
type: Path3D
category: 3D
status: done
fixture: unit-path3d.tscn
image: unit-path3d
renders_as: a curve gizmo for every node
---

# Path3D

Holds a `Curve3D` that its direct PathFollow3D children can ride. Its only visual is an editor gizmo drawn for every node, faint while unselected (ADR-0056). The line samples the baked curve every 0.1 units or less, and every fourth sample draws a fish bone that shows the direction and the roll. The gizmo takes the default project path colour, or `debug_custom_color` when it is not `Color(0, 0, 0, 1)`. A custom colour with no alpha draws nothing. A capture keeps the Gizmos toggle off, so a plain capture draws nothing for the path itself. The fixture's marker spheres trace the arch in both frames.

## Linting

<!-- lint:begin Path3D -->
Strict parsing format-checks these `Path3D` properties, plus 17 inherited from Node3D, 10 inherited from Node. A malformed value is always an **error**; a value that is merely outside a bound is an error only where Godot's setter refuses it, and a **warning** where only the property's inspector hint states the bound (ADR-0032).

| Property | Accepts | Out of range |
| --- | --- | --- |
| `curve` | null, SubResource("id"), ExtResource("id") or Resource("path") |  |
| `debug_custom_color` | Color(r, g, b, a), or the colour string or int it converts |  |

| Rule | Reports | Severity |
| --- | --- | --- |
| `binary-resource-reference` (all nodes) | `binary-resource-reference` | info |
| `valid-node3d-visibility` (type-family match) | `valid-node3d-visibility` | error |
| `valid-path3d` | `path3d-requires-curve` | info |
|  | `curve3d-loadable` | error |
<!-- lint:end -->

The lenient parser copies the raw `curve` reference through with no format check. An absent `curve` or `debug_custom_color` stays unset with no default and no warning.

## Known limitations

- **Approximated** The curve line and its followers omit the closing span of a closed Curve3D ([#1207](https://github.com/Vortiago/textscene-inspector/issues/1207)).
- **Editor only** The gizmo draws with the Gizmos toggle on, and Godot draws no path line while running.
