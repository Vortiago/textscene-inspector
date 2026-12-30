---
type: Sprite2D
category: 2D
fixture: unit-sprite2d.tscn
image: unit-sprite2d
renders_as: an unlit textured quad
---

# Sprite2D

Sprite2D draws a texture as a flat quad on the canvas. The previewer renders it as an
unlit plane at the texture's pixel size, tinted by `modulate`. A Sprite2D with no texture draws
nothing, as Godot does (`sprite_2d.cpp:159`). It samples with the `texture_filter` and `texture_repeat` inherited from its ancestors (see Node2D), unless its CanvasTexture sets its own. A CanvasTexture's `normal_texture` and `specular_texture` shade the sprite under PointLight2D and DirectionalLight2D (see those sheets), also through an AtlasTexture that cuts a cell of the CanvasTexture. A frame or region of a ViewportTexture blends its edge texels with the texels past it, as Godot's filter does. A texture that is set but fails to load draws nothing, as Godot does. Godot's loader leaves a property that names a missing file null (`resource_format_text.cpp:146-154`, `:288-289`).

## A GradientTexture2D with no gradient

<!-- compare: image=unit-sprite2d-gradient-no-gradient status=done fixture=unit-sprite2d-gradient-no-gradient.tscn -->

The texture never gets an image, so a Sprite2D draws Godot's 4 by 4 magenta and black placeholder
(`gradient_texture.cpp:229-233`). Godot sizes the quad by the texture's `width` and `height`. It
divides the source rectangle by the placeholder's size, so the sprite shows the corner texel
stretched. A TextureRect shows the whole checkerboard.

## Transforms snapped to pixels

<!-- compare: image=unit-snap-2d-transforms status=done fixture=snap-2d-transforms/unit-snap-2d-transforms.tscn -->

With the project's `rendering/2d/snap/snap_2d_transforms_to_pixel`, each canvas item rounds its origin to a pixel of the canvas, and its child rounds from that place (`renderer_canvas_cull.cpp:360-365`). A sprite also rounds the corner of its drawn rect (`sprite_2d.cpp:118-120`). A light and an occluder keep their place. The canvas of a view rounds too, as a Camera2D or a CanvasLayer moves it.

## Vertices snapped to pixels

<!-- compare: image=unit-snap-2d-vertices status=done fixture=snap-2d-vertices/unit-snap-2d-vertices.tscn -->

With the project's `rendering/2d/snap/snap_2d_vertices_to_pixel`, each corner of each drawn quad, line, polygon, StyleBox and glyph rounds to a pixel of the target (`canvas.glsl:289-290`). A light and an occluder keep their corners.

## A user's canvas_item shader

<!-- compare: image=unit-sprite2d-canvas-shader status=done fixture=unit-sprite2d-canvas-shader.tscn -->

A Sprite2D whose `material` is a ShaderMaterial of `shader_type canvas_item` draws through Godot's
canvas template with the user's `vertex()` and `fragment()`, as Godot does. The shader reads the
ShaderMaterial's `shader_parameter/*` values, and a child with `use_parent_material` draws with its
parent's material. A shader that Godot does not compile draws as Godot's default canvas shader.

## A user's light() under 2D lights

<!-- compare: image=unit-canvas-shader-light status=done fixture=unit-canvas-shader-light.tscn -->

A Sprite2D whose shader writes `light()` draws under a PointLight2D and a DirectionalLight2D as Godot
does. `light()` runs once for each light, and the light's blend mode adds its `LIGHT` to the colour.
A `NORMAL_MAP` written in `fragment()` reaches `light()` as `NORMAL`.
A `SHADOW_MODULATE` write tints the shadow of a shadowed light.

## A user's shader under shadowed 2D lights

<!-- compare: image=unit-canvas-shader-light-shadows status=done fixture=unit-canvas-shader-light-shadows.tscn -->

Under shadowed lights, the item reads Godot's shadow atlas with each filter and smooth value, and
the occluders take each cull mode, as Godot does.

## A user's canvas_item shader under clip_children

<!-- compare: image=unit-canvas-shader-clip status=done fixture=unit-canvas-shader-clip.tscn -->

A Sprite2D with a user's `canvas_item` shader under a parent with `clip_children` draws inside the
parent's opaque pixels, as Godot does. This holds in clip-only and in clip-and-draw mode. The clip takes the
shaded sprite's bounds from its rect, as Godot's `Item::get_rect` does (`renderer_canvas_render.cpp:59-86`).

## Linting

<!-- lint:begin Sprite2D -->
Strict parsing format-checks these `Sprite2D` properties, plus 12 inherited from Node2D, 16 inherited from CanvasItem, 10 inherited from Node. A malformed value is always an **error**; a value that is merely outside a bound is an error only where Godot's setter refuses it, and a **warning** where only the property's inspector hint states the bound (ADR-0032).

| Property | Accepts | Out of range |
| --- | --- | --- |
| `centered` | true or false |  |
| `flip_h` | true or false |  |
| `flip_v` | true or false |  |
| `frame` | integer >= 0 | error below |
| `frame_coords` | Vector2i(x, y), both >= 0, or the Vector2 spelling Godot converts | error below |
| `hframes` | integer 1-16384 | error below, warning above |
| `offset` | Vector2(x, y), or the Vector2i spelling Godot converts |  |
| `region_enabled` | true or false |  |
| `region_filter_clip_enabled` | true or false |  |
| `region_rect` | Rect2(x, y, w, h), or the Rect2i spelling Godot converts |  |
| `texture` | null, SubResource("id"), ExtResource("id") or Resource("path") |  |
| `vframes` | integer 1-16384 | error below, warning above |

| Rule | Reports | Severity |
| --- | --- | --- |
| `binary-resource-reference` (all nodes) | `binary-resource-reference` | info |
| `valid-canvasitem-clip-ancestry` (type-family match) | `canvasitem-ancestor-clips-children` | warning |
|  | `canvasitem-ancestor-is-canvasgroup` | warning |
| `valid-sprite2d-resources` | `sprite2d-requires-texture` | info |
|  | `sprite2d-frame-range` | error |
|  | `sprite2d-frame-coords-range` | error |
|  | `sprite2d-frame-remapped` | warning |
|  | `sprite2d-region-configuration` | info |
<!-- lint:end -->

`hframes`, `vframes`, `frame` and `frame_coords` are replayed in file order as Godot's
setters apply them. A refused `frame` stays `0`, and a later `hframes` re-maps one that
landed. `centered` falls back to `true`, `flip_h`, `flip_v` and `region_enabled` to
`false` and `offset` to `(0, 0)`. A `region_rect` that fails its grammar is left unset,
and `texture` is stored with no reference check.
