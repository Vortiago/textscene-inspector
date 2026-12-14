---
type: CanvasGroup
category: 2D
fixture: unit-canvas-group-self-modulate.tscn
image: unit-canvas-group-self-modulate
renders_as: its children drawn into one buffer, composited by one rect
---

# CanvasGroup

CanvasGroup draws its children at its own `z_final` into one transparent buffer, then draws one
rect over their bounds that blends the buffer once. The rect multiplies the buffer by the group's
`modulate` and `self_modulate`, and the children take the `modulate` too, so its alpha applies
twice.

## Linting

<!-- lint:begin CanvasGroup -->
Strict parsing format-checks these `CanvasGroup` properties, plus 12 inherited from Node2D, 16 inherited from CanvasItem, 10 inherited from Node. A malformed value is always an **error**; a value that is merely outside a bound is an error only where Godot's setter refuses it, and a **warning** where only the property's inspector hint states the bound (ADR-0032).

| Property | Accepts | Out of range |
| --- | --- | --- |
| `clear_margin` | float >= 0 | error below |
| `fit_margin` | float >= 0 | error below |
| `use_mipmaps` | true or false |  |

| Rule | Reports | Severity |
| --- | --- | --- |
| `binary-resource-reference` (all nodes) | `binary-resource-reference` | info |
| `valid-canvasitem-clip-ancestry` (type-family match) | `canvasitem-ancestor-clips-children` | warning |
|  | `canvasitem-ancestor-is-canvasgroup` | warning |
| `valid-canvasgroup-ancestry` | `canvasgroup-ancestor-clips-children` | warning |
|  | `canvasgroup-nested-in-canvasgroup` | warning |
<!-- lint:end -->

The lenient parser keeps the default 10 for a negative `fit_margin` or `clear_margin`, which each
setter refuses. `clear_margin` changes no pixel, and `use_mipmaps` changes only a group shader that
reads a lower level of the buffer.

## Modulate

<!-- compare: image=unit-canvas-group-modulate status=done fixture=unit-canvas-group-modulate.tscn -->

The group's `modulate` reaches the squares and the rect, so the composite is fainter than the plain
Node2D beside it.

## A child at another z

<!-- compare: image=unit-canvas-group-z-escape status=done fixture=unit-canvas-group-z-escape.tscn -->

A child whose `z_final` differs from the group's draws on its own, outside the buffer.

## Material

<!-- compare: image=unit-canvas-group-material status=done fixture=unit-canvas-group-material.tscn -->

A CanvasItemMaterial on the group replaces the group shader. The rect draws white times the group
colour with the material's blend mode, and the children stay in the buffer, unseen.

## Shader

<!-- compare: image=unit-canvas-group-shader status=done fixture=unit-canvas-group-shader.tscn -->

A ShaderMaterial on the group replaces the group shader. Its `hint_screen_texture` uniform reads
the group buffer, so the shader sees the children over transparent black and draws over the whole
fitted rect. The read takes the uniform's filter and repeat hints, as the `canvas-group-shader-hints` golden shows.

## Sibling groups

<!-- compare: image=unit-canvas-group-siblings status=done fixture=unit-canvas-group-siblings.tscn -->

Each group reads its own buffer even when adjacent groups use the same shader. Both pairs of
squares show blue over red at half opacity in the overlap.

## Nested group

<!-- compare: image=unit-canvas-group-nested status=done fixture=unit-canvas-group-nested.tscn -->

A group inside another group draws as a plain white rect of its own colour into the outer buffer,
and the outer group composites both.

## Y-sorted group

<!-- compare: image=unit-canvas-group-y-sort status=done fixture=unit-canvas-group-y-sort.tscn -->

A y-sorted CanvasGroup groups nothing, so its children draw as a Node2D's would. A group under a
y-sorted parent composites as usual.

## Control children

<!-- compare: image=unit-canvas-group-control-children status=done fixture=unit-canvas-group-control-children.tscn -->

Control children draw into the group's buffer as Node2D children do, and composite with the group's
`self_modulate`.

## Mipmaps

<!-- compare: image=unit-canvas-group-mipmaps status=done fixture=unit-canvas-group-mipmaps.tscn -->

With `use_mipmaps`, Godot blurs the levels of the group buffer over the group rect, the fitted rect
grown by `clear_margin`, once the children are drawn. A group shader that reads a level sees that blur.

## Screen read inside a group

<!-- compare: image=unit-canvas-group-child-reader status=done fixture=unit-canvas-group-child-reader.tscn -->

A child whose shader reads `hint_screen_texture` reads the canvas as drawn before the group. A
reader after the group reads the group buffer, which is Godot's back buffer.
