---
type: PointLight2D
category: 2D
fixture: unit-pointlight2d.tscn
image: unit-pointlight2d
group: Lighting
renders_as: the light's cookie multiplied into every CanvasItem beneath it
---

# PointLight2D

PointLight2D lights the canvas with a `texture` cookie tinted by `color` and scaled by
`color.a` times `energy` (`canvas.glsl:794`), and draws nothing itself. The previewer
accumulates each light into an offscreen buffer that every lit CanvasItem multiplies its
albedo against, which is Godot's own arithmetic. The `pointlight2d-color-alpha` golden holds
an ADD light of alpha 0.6 and a SUB light of alpha 0.5 at energy 1.5 to Godot's frame. The previewer samples the cookie clamped at its quad edge. Godot resolves a
canvas item's default repeat to the viewport's disabled default (`viewport.h:419-420`,
`viewport.cpp:4009`, `renderer_canvas_render_rd.cpp:2344`), and the light tap uses that
item sampler (`canvas.glsl:774-782`). A light with no `texture` lights nothing and draws no
placeholder, as `pnpm ref:godot` measures. A `texture` that is set but fails to load lights nothing too,
as Godot does: its loader leaves the property null (`resource_format_text.cpp:146-154`).
A `GradientTexture2D` with no `gradient` holds no image, so the light draws Godot's 4 by 4 magenta and
black placeholder at its own size (`gradient_texture.cpp:229-233`, `texture_storage.cpp:588-595`).
In a `use_hdr_2d` canvas the light adds to the linear albedo with no clamp, and its colour and cookie
stay as authored (`canvas.glsl:715-760`). In a `gl_compatibility` project it adds to the sRGB albedo.
The SubViewport sheet shows it.

## Blend modes

<!-- compare: image=unit-pointlight2d-blend status=done fixture=unit-pointlight2d-blend.tscn -->

Three identical lights over one grey surface, one per `blend_mode`. ADD brightens, SUB
darkens by the same cookie and MIX interpolates toward the light, each landing on Godot.

## An inline gradient cookie, a canvas tint, and an unshaded item

<!-- compare: image=unit-pointlight2d-gradient status=done fixture=unit-pointlight2d-gradient.tscn -->

Two torches share one inline `GradientTexture2D` cookie under a CanvasModulate. The
`light_mode = 1` panel keeps its authored colour and stops the torch at its edge, as an
unshaded item does in Godot.

## The cookie's edge

<!-- compare: image=unit-pointlight2d-cookie-edge status=done fixture=unit-pointlight2d-cookie-edge.tscn -->

Godot samples a cookie from a light atlas cleared to transparent black (`texture_storage.cpp:3204`).
A linear tap therefore fades the outer half texel to nothing (`canvas.glsl:782`). Three lights with an
opaque cookie show the fade at the quad edge: an ADD, a MIX and a MIX at negative energy. Each
quad edge lies between two pixels, and each light lands on Godot.

## Light Only items

<!-- compare: image=unit-pointlight2d-lightonly status=done fixture=unit-pointlight2d-lightonly.tscn -->

`light_mode = 2` draws an item only where a light reaches it. The two lit panels keep
their authored colour under the cookie, the unlit one draws nothing, and none of them
takes the canvas tint.

## Cull masks: which items a light reaches

<!-- compare: image=unit-pointlight2d-cull-mask status=done fixture=unit-pointlight2d-cull-mask.tscn -->

A light reaches an item only where `range_item_cull_mask` and the item's `light_mask`
share a bit. Four panels under a warm and a cool light take the warm one, the cool one,
both, or neither.

## The z window: which z planes a light reaches

<!-- compare: image=unit-pointlight2d-range-z status=done fixture=unit-pointlight2d-range-z.tscn -->

A light reaches an item only while its accumulated `z_index` lies inside `range_z_min`
to `range_z_max`, both ends inclusive. The panel at `z_index = 5` stays at the bare
canvas tint.

## The layer window: which canvases a light reaches

<!-- compare: image=unit-pointlight2d-range-layer status=done fixture=unit-pointlight2d-range-layer.tscn -->

`range_layer_min` and `range_layer_max` default to `0`, the world canvas, while a
CanvasLayer defaults to `1`. So an untouched light lights the world panel and never the
HUD panel.

## Soft shadows: shadow_filter and shadow_filter_smooth

<!-- compare: image=unit-pointlight2d-shadow-pcf5 status=done fixture=unit-pointlight2d-shadow-pcf5.tscn -->

`shadow_filter = PCF5` or `PCF13` averages taps offset in angle across Godot's polar
shadow map, so the boundary is a stepped ramp that widens with distance. The previewer
builds the same map and taps it in the light's fragment shader, as Godot's Vulkan renderer
does (ADR-0066).

## An unfiltered shadow edge far from its light

<!-- compare: image=unit-pointlight2d-shadow-none-bins status=done fixture=unit-pointlight2d-shadow-none-bins.tscn -->

`shadow_filter = NONE` reads one polar bin per pixel (`canvas.glsl:507-510`), so the edge of
the shadow is a staircase of bins. Each bin spans more pixels further from the light, so the
steps grow along the edge.

## One PCF5 tap per bin, far from its light

<!-- compare: image=unit-pointlight2d-shadow-pcf5-bins status=done fixture=unit-pointlight2d-shadow-pcf5-bins.tscn -->

At `shadow_filter_smooth = 0` the five PCF5 taps are one bin apart. Each tap mixes two
neighbouring bins by how far past the first one it lands (`canvas.glsl:392-399`), which
shifts the edge by half a bin.

## An occluder end on a bin centre

<!-- compare: image=unit-pointlight2d-shadow-end-on-bin status=done fixture=unit-pointlight2d-shadow-end-on-bin.tscn -->

Godot draws each occluder edge as a quad into the map's row, so a bin is shadowed when the
rasteriser covers its pixel centre. The top-left rule counts a centre exactly on an end only from
the left of that end. The previewer builds its map by the same rule. Here the end sits on a centre
at the right of the occluder, so the penumbra starts one bin later.

## The shadow atlas size

<!-- compare: image=unit-pointlight2d-shadow-atlas-size status=done fixture=shadow-atlas-size/unit-pointlight2d-shadow-atlas-size.tscn -->

`rendering/2d/shadow_atlas/size` sets the bins in each light's polar map, 2048 by default
(`renderer_canvas_render_rd.cpp:2060`). A smaller size makes each bin and each PCF tap wider, so
the penumbra widens and its staircase coarsens. The previewer reads the setting and builds the map to
that size. Below 512, Godot reads the map of the wrong light when two lights cast shadows
(`canvas.glsl:394`), and the previewer does not.

## A GradientTexture2D with no gradient

<!-- compare: image=unit-pointlight2d-gradient-no-gradient status=done fixture=unit-pointlight2d-gradient-no-gradient.tscn -->

The texture never gets an image. The light draws the placeholder at its own 4 by 4 size times
`texture_scale`, not at the texture's `width` and `height`. At scale 1 that is 8 magenta texels.

## Shadow receivers: shadow_item_cull_mask

<!-- compare: image=unit-pointlight2d-shadow-item-mask status=done fixture=unit-pointlight2d-shadow-item-mask.tscn -->

`shadow_item_cull_mask` picks the occluders that cast and the items that take the shadow.
The light reaches both panels, but only the upper panel's `light_mask` meets the mask, so
the lower panel stays lit behind the bar.

## Light order: a MIX light over a light of another mask

<!-- compare: image=unit-pointlight2d-mix-order status=done fixture=unit-pointlight2d-mix-order.tscn -->

Godot applies every light on an item's list in order, whatever each light's `range_item_cull_mask`
(`renderer_canvas_render_rd.cpp:2365-2384`). The MIX light reaches the surface through mask 2 and
the ADD light through mask 1. Where both reach, the MIX light mixes from what the ADD light left.

## Light order across CanvasLayers

<!-- compare: image=unit-canvas-layer-light-order status=done fixture=unit-canvas-layer-light-order.tscn -->

A viewport gathers the lights of its own canvas first, then those of each CanvasLayer in tree order
(`renderer_viewport.cpp:441`), whatever the layer index. The MIX light sits in a CanvasLayer ahead
of the ADD light in the tree, and still mixes from what the ADD light left.

## Many cull masks on one item

<!-- compare: image=unit-pointlight2d-many-masks status=done fixture=unit-pointlight2d-many-masks.tscn -->

Six lights, one mask bit each, reach one surface whose `light_mask` holds all six. Godot
draws every light on the item's list, however many masks the canvas holds
(`renderer_canvas_render_rd.cpp:2366`).

## A MIX light with a shadow_color

<!-- compare: image=unit-pointlight2d-mix-shadow-color status=done fixture=unit-pointlight2d-mix-shadow-color.tscn -->

Where a MIX light is blocked, Godot mixes the colour under it toward `shadow_color` by
`shadow_color.a` (`canvas.glsl:544-546`, `:559-560`). The ADD light under it dims there too, behind
the bar on the right.

## A MIX light over a tinted shadow

<!-- compare: image=unit-pointlight2d-mix-over-shadow-color status=done fixture=unit-pointlight2d-mix-over-shadow-color.tscn -->

A MIX light mixes the tinted shadow under it like any other colour. The green MIX light
replaces the blue `shadow_color` of the light on the left where both reach.

## At most 15 lights on one item

<!-- compare: image=unit-pointlight2d-item-light-cap status=done fixture=unit-pointlight2d-item-light-cap.tscn -->

An item takes at most 15 positional lights, in tree order. A light counts only where its rect
meets the item's rect, and only while its rect meets the view. The green light reaches only
the left panel, so the left panel fills its 15 lights before the red light. The right panel
takes the red light.

## A light past the project rect

<!-- compare: image=unit-pointlight2d-stage-margin-cap status=done fixture=unit-pointlight2d-stage-margin-cap.tscn -->

The viewport a light must meet is the editor's whole view, not the project rect: Godot's editor
viewport is its panel (`renderer_viewport.cpp:390`). Eight small lights sit right of the project
rect and come first in tree order. They take eight of the surface's 15 slots, so only seven of the
lights inside the rect reach it.

## A pan that moves a light into the cap

<!-- compare: image=unit-pointlight2d-pan-light-edge status=done fixture=unit-pointlight2d-pan-light-edge.tscn -->

A pan that brings a light onto the screen can change which 15 lights an item takes. Edge comes
first in tree order. Once Edge meets the view, the floor drops Green, its last light. The previewer
builds each item's list in the frame that draws it (`renderer_canvas_render_rd.cpp:2366`). So the
frame that moves the view already draws the new list.

## At most 256 lights in one render

<!-- compare: image=unit-canvas-light-render-budget status=done fixture=unit-canvas-light-render-budget.tscn -->

One render takes 256 lights: the directional lights first, then the positional lights in what is
left, in list order (`renderer_canvas_render_rd.cpp:525-530`, `:592-596`). A light past it draws
nothing and does not count toward the 15 an item takes. A light whose rect misses the viewport is
not listed. Here 100 directional lights leave room for the first 156 positional lights.

## Height on a normal-mapped item

<!-- compare: image=unit-pointlight2d-normal-map-height status=done fixture=unit-pointlight2d-normal-map-height.tscn -->

A Sprite2D, Polygon2D, Line2D, AnimatedSprite2D, CPUParticles2D, MeshInstance2D, TileMapLayer or
TileMap whose CanvasTexture has a `normal_texture` takes each light at an angle, so `height`
counts. Here two Sprite2Ds carry the same normal map, which tilts to +x. The light at height 0
lights only the side that faces it. The light at height 50 also reaches the side that faces away and the top.
The previewer keeps each light that reaches a normal-mapped item in a buffer of its own. The item
shades each one by its normal, then blends them in Godot's order.

## Specular on a normal-mapped item

<!-- compare: image=unit-pointlight2d-normal-map-specular status=done fixture=unit-pointlight2d-normal-map-specular.tscn -->

`specular_shininess` below 1 adds Godot's Blinn highlight, scaled by `specular_color` and the
`specular_texture`. Godot shades specular only with a normal map. The highlight lands on Godot.

## Canvas template

A lit item draws once through the canvas template's lit variant, as
Godot does (`canvas.glsl:727-850`). The light's row in `light_array` holds its colour, blend mode,
height and its texture's rect in the light atlas. The item takes the first 15 positional lights that
meet its rect. A shadowed light draws its occluders into Godot's shadow atlas, which the lit variant
reads with the light's filter, as Godot does (`renderer_canvas_render_rd.cpp:1027-1210`).
Lit items that Godot adds to one batch draw as one instanced draw, and each instance reads its own lights
(`canvas.glsl:339`).

## Linting

<!-- lint:begin PointLight2D -->
Strict parsing format-checks these `PointLight2D` properties, plus 15 inherited from Light2D, 12 inherited from Node2D, 16 inherited from CanvasItem, 10 inherited from Node. A malformed value is always an **error**; a value that is merely outside a bound is an error only where Godot's setter refuses it, and a **warning** where only the property's inspector hint states the bound (ADR-0032).

| Property | Accepts | Out of range |
| --- | --- | --- |
| `height` | float >= 0 | warning below |
| `offset` | Vector2(x, y), or the Vector2i spelling Godot converts |  |
| `texture` | null, SubResource("id"), ExtResource("id") or Resource("path") |  |
| `texture_scale` | float 0.01-50, never exactly 0 | warning |

| Rule | Reports | Severity |
| --- | --- | --- |
| `binary-resource-reference` (all nodes) | `binary-resource-reference` | info |
| `valid-canvasitem-clip-ancestry` (type-family match) | `canvasitem-ancestor-clips-children` | warning |
|  | `canvasitem-ancestor-is-canvasgroup` | warning |
| `valid-pointlight2d-ranges` | `pointlight2d-requires-texture` | warning |
|  | `pointlight2d-inverted-z-range` | info |
|  | `pointlight2d-inverted-layer-range` | info |
<!-- lint:end -->

The linter warns (`resource-type-excluded-by-hint`) when `texture` holds a class its hint excludes, such as an `AtlasTexture`. Godot's editor never offers such a class, and the setter keeps it with a debug warning (`light_2d.cpp:396-405`).

`enabled` falls back to `true`, `energy` and `texture_scale` to `1.0`, `height` to `0`,
`offset` to `(0, 0)` and `blend_mode` to `0` (ADD), each with a warning. `color` falls back to opaque
white silently. `texture` is stored with no reference check.
