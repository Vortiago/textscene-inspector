---
type: DirectionalLight2D
category: 2D
fixture: unit-directionallight2d.tscn
image: unit-directionallight2d
group: Lighting
renders_as: one term over the whole light buffer that every lit CanvasItem multiplies in
---

# DirectionalLight2D

DirectionalLight2D lights the whole canvas with `color`, blended by `color.a` times `energy`
(`renderer_canvas_render_rd.cpp:556`, `canvas.glsl:549-563`), and draws nothing itself. It reaches every lit item on its canvas layers whatever the item's `light_mask` or
`z_index`. The previewer adds it to the light buffer a PointLight2D uses. The three panels
take one warm light, and the clear colour below them takes none. In a `use_hdr_2d` canvas the light
adds to the linear albedo with no clamp, and its colour stays as authored (`canvas.glsl:715-760`).
In a `gl_compatibility` project it adds to the sRGB albedo. The SubViewport sheet shows it.

## Hard shadows: a parallel shadow map
<!-- compare: image=unit-directionallight2d-shadow status=done fixture=unit-directionallight2d-shadow.tscn -->

A square occluder under a light turned 0.5 rad casts a band down and to the left. Godot
measures depth along the light across the view's diagonal
(`renderer_canvas_render_rd.cpp:1140-1146`). The previewer
builds the same 1D map, so the band covers the occluder's inside too. It culls an occluder
on its local bounds, as Godot does (`renderer_viewport.cpp:635`).

An occluder casts only from the downstream half of the map's depth. Godot builds the map's
projection with a depth range of -1 to 1 and never corrects it, so the RenderingDevice clips the
upstream half (`renderer_canvas_render_rd.cpp:1166-1167`). An occluder more than
`max_distance / 2` upstream of the view's centre casts nothing, and the previewer clips it too.
The `directionallight2d-max-distance-clip` golden holds one clipped and one casting occluder at
`max_distance` 150 to Godot's frame.

The map spans the canvas's own view. On the main canvas that is the editor's whole view, since
Godot's editor viewport is its panel (`renderer_viewport.cpp:390`). No Camera2D becomes current in
Godot's editor (`camera_2d.cpp:354`), and the previewer draws the canvas as the editor does. In a SubViewport the map spans `Rect2(0, 0, size)` through
the viewport's camera. Every occluder casts on every lit item: the directional pass reads no
`shadow_item_cull_mask` on the item (`canvas.glsl:747`).

## An occluder past the project rect

<!-- compare: image=unit-directionallight2d-stage-margin-shadow status=done fixture=unit-directionallight2d-stage-margin-shadow.tscn -->

The light points up and to the side. Its one occluder sits below the project rect, inside the
editor's view. It casts a band up into the rect, as the map spans the whole view.

## Soft shadows: shadow_filter and shadow_filter_smooth
<!-- compare: image=unit-directionallight2d-shadow-pcf5 status=done fixture=unit-directionallight2d-shadow-pcf5.tscn -->

`shadow_filter = PCF5` averages five taps across the parallel map. The taps keep one width
along the whole band, unlike a point light's penumbra, which widens with distance.

## An occluder end on a bin centre
<!-- compare: image=unit-directionallight2d-shadow-end-on-bin status=done fixture=unit-directionallight2d-shadow-end-on-bin.tscn -->

An end that lands exactly on a bin centre covers that bin only from its left, the rasteriser's
top-left rule, as on a PointLight2D's map. Here the end is the right side of the occluder, so the
shadow stops one column short of it.

## The shadow atlas size
<!-- compare: image=unit-directionallight2d-shadow-atlas-size status=done fixture=shadow-atlas-size/unit-directionallight2d-shadow-atlas-size.tscn -->

`rendering/2d/shadow_atlas/size` sets the bins in the parallel map, 2048 by default. A smaller
size makes each PCF tap wider, so the penumbra widens. The previewer reads the setting and builds the
map to that size.

## The eight-light cap and CanvasLayers
<!-- compare: image=unit-directionallight2d-canvas-layer-cap status=done fixture=unit-directionallight2d-canvas-layer-cap.tscn -->

Godot stops listing at the eighth light with a `break` that leaves the loop of one canvas only
(`renderer_viewport.cpp:511`). A CanvasLayer's light after eight root lights is the ninth, and it
lights the world as the first eight do.

## At most 256 lights in one render
<!-- compare: image=unit-directionallight2d-render-budget status=done fixture=unit-directionallight2d-render-budget.tscn -->

One render takes 256 lights, the directional lights first (`renderer_canvas_render_rd.cpp:525-530`).
A directional light past them lights nothing. Here the red and green lights past the 256th leave
the square untinted by them.

## Height on a normal-mapped item

<!-- compare: image=unit-directionallight2d-normal-map status=done fixture=unit-directionallight2d-normal-map.tscn -->

`height` tilts the light from the canvas plane, 0, toward the viewer, 1. A plain Sprite2D takes it
head-on whatever the height. Two normal-mapped ones take it by their normals: Flat tilts to +x, and
Dome sweeps from -x to +x. Each lands on Godot. A Polygon2D, Line2D, AnimatedSprite2D,
CPUParticles2D, MeshInstance2D, TileMapLayer or TileMap takes a normal map the same way.

## Canvas template

A lit item draws once through the canvas template's lit variant, as Godot does
(`canvas.glsl:727-850`). Directional rows come first in `light_array`, and every lit item reads them.
A shadowed DirectionalLight2D draws its occluders into Godot's shadow atlas, after the point lights
(`renderer_viewport.cpp:439-645`).

## Linting

<!-- lint:begin DirectionalLight2D -->
Strict parsing format-checks these `DirectionalLight2D` properties, plus 15 inherited from Light2D, 12 inherited from Node2D, 16 inherited from CanvasItem, 10 inherited from Node. A malformed value is always an **error**; a value that is merely outside a bound is an error only where Godot's setter refuses it, and a **warning** where only the property's inspector hint states the bound (ADR-0032).

| Property | Accepts | Out of range |
| --- | --- | --- |
| `height` | float 0-1 | warning |
| `max_distance` | float >= 0 | warning below |

| Rule | Reports | Severity |
| --- | --- | --- |
| `binary-resource-reference` (all nodes) | `binary-resource-reference` | info |
| `valid-canvasitem-clip-ancestry` (type-family match) | `canvasitem-ancestor-clips-children` | warning |
|  | `canvasitem-ancestor-is-canvasgroup` | warning |
| `valid-directionallight2d-ranges` | `directionallight2d-inverted-layer-range` | info |
<!-- lint:end -->

`enabled` falls back to `true`, `energy` to `1.0`, `height` to `0`, `max_distance` to
`10000` and `blend_mode` to `0` (ADD), each with a warning. `color` falls back to opaque
white silently.
