---
type: TileMapLayer
category: 2D
renders_as: batched textured tile quads
---

# TileMapLayer

TileMapLayer paints a grid of tiles from a TileSet atlas. The previewer decodes `tile_map_data` at
parse time. It draws each rendering quadrant as one or more canvas items, a new one at each change
of tile material or `z_index`. The quadrant's cells draw
in Godot's order, x then y (`tile_map_layer.cpp:306-311`), with each run of cells from one atlas
source batched into one quad mesh. Under `use_texture_padding` (the default), a tile samples
only its own texels and repeats its edge texels outward, as Godot's padded atlas copy does.
A filtered tile then shows no seam from its neighbour. Godot builds that copy once, from the texture's image at load (`tile_set.cpp:5622-5654`). So a padded `ViewportTexture` source draws its target as it stands before its first render: black when opaque and clear when transparent. One that Godot never sets up draws the placeholder. Tiles sample with the layer's inherited `texture_filter` and `texture_repeat`, or with those of the atlas source's CanvasTexture where it sets them.
A cell whose atlas source has no texture draws nothing (`tile_map_layer.cpp:724`). A texture that is set but fails to load draws nothing too, as Godot does (`tile_map_layer.cpp:2676-2677`). In a TileSet file, Godot's loader leaves that texture null. An inline TileSet that names a missing file fails the whole scene in Godot (`resource_format_text.cpp:644-648`).

## Tile grid

<!-- compare: image=unit-tile-map-layer status=limitation fixture=unit-tile-map-layer.tscn -->

A rendering quadrant is a `rendering_quadrant_size` square of cells, or one tile row of a
y-sorted layer. Each quadrant takes its own lights, so a large layer is not held to 15
positional lights in total.

Animated tiles follow shader `TIME` (`tile_map_layer.cpp:2704-2722`, `renderer_canvas_render_rd.cpp:2879-2886`).
The previewer starts with **Display > Play shaders** off.
Switching it on starts playback. Switching it off holds the current frame.
The In-game view always plays the frames. Each alternative shares the tile's durations and speed.
The padded atlas repeats the edges of every frame in the diffuse, normal and specular maps.
Random starts use the layer path, so a reload keeps the pattern.
The offset also selects the frame at `TIME` zero.

## Y-sorted layer with a transform

<!-- compare: image=unit-tile-map-layer-y-sort-transform status=done fixture=unit-tile-map-layer-y-sort-transform.tscn -->

This y-sorted layer turns 30 degrees and scales by 1.5 in its parent. It draws each tile row through its whole transform. A row sorts by the y of its origin in the parent's space (`renderer_canvas_cull.cpp:131`). The two white bars hide under the rows that sort below them. Rows that a rotation lays on one y keep their order within `is_equal_approx`. The previewer matches Godot 4.6.3 at rotations 0, 30 and -90 degrees, scales 0.5, 2, (-1, -1) and (1, -1), and skew 0.3.

## Child nodes of a y-sorted layer

<!-- compare: image=unit-tile-map-layer-y-sort-children status=done fixture=unit-tile-map-layer-y-sort-children.tscn -->

A y-sorted layer sorts its tile rows with its child nodes by y (`renderer_canvas_cull.cpp:110-170`). A child draws over the rows above its y and under the rows below it. The left layer roots a sort and the right layer sits in a y-sorted Node2D. The cyan and yellow children each cover row 0 and sit under row 1. A child that ties a row in y draws over it, and a y-sorted child merges its own children into the sort. A y-sorted TileMap with a y-sorted layer sorts the same way. A child that an AnimationPlayer moves across a row re-sorts on the frame the mixer moves it. The previewer matches Godot 4.6.3 in each case, and at 0.5 s of the `unit-tile-map-layer-y-sort-animated-child` clip. A track on the transform of a y-sorted layer in a y-sorted Node2D moves every row of the layer. The layer's path names the group the rows share. The rows re-sort against the layer's siblings on the frame the mixer moves the layer. At 0.5 s of `unit-tile-map-layer-y-sort-animated-layer` the rows sort at y 132, 196 and 260. The white bar (240) draws over rows 0 and 1 and under row 2. The previewer matches Godot 4.6.3 at that pose, as a static scene with the layer at y 100.

## Scene tiles

<!-- compare: image=unit-tile-map-layer-scene-tiles status=done fixture=unit-tile-map-layer-scene-tiles.tscn -->

A cell that names a scene tile of a `TileSetScenesCollectionSource` instantiates that scene at the cell (`tile_map_layer.cpp:1569-1659`). The instances come after the layer's authored children, in the order of `tile_map_data`. The instance is an ordinary instanced scene, so a later instance draws over an earlier one and over an authored child. A Node2D root takes the cell's flip and transpose bits and a Control root ignores them (`:1706-1723`). A scene id the source lacks, atlas coords other than (0, 0) and a missing source draw nothing. A root that is no CanvasItem is refused. A scene that fails to load, or that is no PackedScene, leaves the tile with no scene. A scene Godot refuses to instantiate draws nothing. A disabled layer draws no instance. An instance has no row in the Scene tree, and a click on it selects the layer. On a y-sorted layer an instance sorts with the rows and the child nodes. It sorts on the origin of its root and in the z bucket of its root. A Control root draws at the cell centre plus its position, rounded to whole pixels (`:1636`). An odd tile size shows this. A `top_level` Control root ignores the layer's transform and draws in the canvas at that sum (`canvas_item.cpp:565-571`). The previewer matches Godot 4.6.3 in each case.

## Scene tile placeholder

<!-- compare: image=unit-tile-map-layer-scene-tile-placeholders status=done fixture=unit-tile-map-layer-scene-tile-placeholders.tscn -->

The editor marks a scene tile with a translucent disc when the tile has no scene or sets `display_placeholder` (`tile_map_layer.cpp:1661-1700`). A scene that failed to load, or whose root is no CanvasItem, leaves the tile with no scene. The disc has a quarter of the shorter tile side as radius, and its colour comes from the tile's ids. The previewer draws the disc while the Gizmos toggle is on, tinted by the layer's modulate, and a capture keeps the toggle off. A running game draws no disc, so Godot's reference render shows none.

## Padded atlas from a ViewportTexture

<!-- compare: image=unit-tile-atlas-viewport-padding status=done fixture=unit-tile-atlas-viewport-padding.tscn -->

Two padded layers draw tiles from an AtlasTexture over one ViewportTexture. Only the right TileSet is local to scene. The left samples the placeholder at its padded regions, and the right draws the opaque target as it stands before its first render: black.

## Atlas over a ViewportTexture file

<!-- compare: image=unit-tile-atlas-viewport-texture-file status=done fixture=unit-tile-atlas-viewport-texture-file.tscn -->

Two layers name a ViewportTexture as their atlas texture, one inline and one from a `.tres`. A ViewportTexture reports no area while the scene loads, so `create_tile` finds room for no tile and neither layer draws (`tile_set.cpp:4985`). The previewer loads the texture's file before it creates any tile.

## Normal map

<!-- compare: image=unit-tilemaplayer-normal-map status=done fixture=unit-tilemaplayer-normal-map.tscn -->

An atlas source whose texture is a CanvasTexture lights its tiles through the `normal_texture` and
`specular_texture` under PointLight2D and DirectionalLight2D. Each run of cells from one source
binds the maps of that source. A source with no normal map keeps the plain accumulation. A cell's
flips negate the matching normal component, and its transpose swaps the two and negates both first. The tile's own
flips compose as they do for the drawn cell (`canvas.glsl:655-661`). The layer's rotation and scale turn the normal after that
(`canvas.glsl:708-710`). A TileMap lights its layers the same way.

## Normal and specular maps of a padded atlas

<!-- compare: image=unit-tilemaplayer-padded-maps status=done fixture=unit-tilemaplayer-padded-maps.tscn -->

The atlas of this CanvasTexture has margins and separation. The left tile tilts to +x with a red highlight,
and the right one tilts to -x with a green highlight. Padding copies both maps
onto the grid of the diffuse (`tile_set.cpp:5693-5716`), so each tile reads its own texels of all three.
A map with another size than the diffuse keeps that grid. An AtlasTexture over a CanvasTexture pads its
image alone, so its tiles have no maps.

## A user's canvas_item shader

<!-- compare: image=unit-canvas-shader-items status=done fixture=unit-canvas-shader-items.tscn -->

A TileMapLayer whose `material` is a ShaderMaterial of `shader_type canvas_item` draws each tile through
Godot's canvas template with the user's shader. A tile whose TileData has its own `material` draws with
that material instead. Flips, transpose, tile `modulate`, `uv_clipping` and the padded atlas of
`use_texture_padding` follow `draw_tile` (`tile_set.cpp`). A ViewportTexture source pads as Godot pads its image
at load. A viewport never set up gives the placeholder, and a set-up one gives its target before the first render.
A 2D light shades such a tile as it shades any other.

## Tile occluders

<!-- compare: image=unit-tile-map-layer-occluders status=done fixture=unit-tile-map-layer-occluders.tscn -->

A tile's occluder polygons on a TileSet occlusion layer cast 2D shadows in the layer's `light_mask`, as a
LightOccluder2D at the cell centre does (`tile_map_layer.cpp:666-684`). With the layer's `sdf_collision`,
they also write the canvas SDF that `texture_sdf` reads. A cell's flip and transpose bits make a new closed
polygon with no cull mode, as Godot does (`tile_set.cpp:6325-6340`). A hidden or disabled layer, and one with
`occlusion_enabled` off, casts nothing. The image shows the SDF of one closed and one open polygon at each of
the eight cell transforms.

## Tile collision shapes

<!-- compare: image=unit-tile-map-layer-collision-shapes status=limitation fixture=unit-tile-map-layer-collision-shapes.tscn -->

The collision polygons of the tiles draw as Godot's physics bodies hold them. Each square of
`physics_quadrant_size` cells merges the polygons that share a physics layer, a constant velocity and a
one-way margin. One-way polygons merge along a row only. The merge cuts into convex pieces
(`tile_map_layer.cpp:751-960`), and each piece draws a face and lighter edges. Every body takes a small
seeded change of the debug colour (`tile_map_layer.cpp:1081-1171`).

The shapes draw 4095 above the layer's own z. They take the layer's transform, `modulate` and visibility,
and not its `self_modulate`, material or light mask. In a y-sorted layer, each square of 16 by 16 cells sorts
on its own y (`renderer_canvas_cull.cpp:110`).

The Collisions toggle shows the shapes, as Visible Collision Shapes does. A layer with
`collision_visibility_mode` at Force Show draws them without it, and one at Force Hide never draws them.

The image keeps the toggle off, so only the Force Show layer shows its shapes.

The shapes differ from Godot in these cases:

- The layers of a TileMap, a deprecated node, follow the toggle alone and ignore its `collision_visibility_mode`.
- A TileSet that writes a source before the physics layers keeps the polygons that Godot drops.
- When an animation moves a y-sorted layer, or a y-sorted node above it, the shapes sort by the authored y.
- The shapes draw after every child on the same z, such as the shapes of a nested layer. Godot draws them
  before the second child.
- Tiles thousands of cells from the origin split into other convex pieces.
- A polygon edge near 1,000,000 px long loses precision in the merge.
- A body draws no shape where its polygons take too much work to merge, and a warning names its layer. The limit
  is twice the work of 16 by 16 tiles that each have an eight-sided hole. The bodies of a layer share a second
  limit, which grows with its cells. The bodies past it draw no shape. The colours of the rest can change.
- The colour is the default of `debug/shapes/collision/shape_color`. A project that sets its own keeps the default here.

## Linting

<!-- lint:begin TileMapLayer -->
Strict parsing format-checks these `TileMapLayer` properties, plus 12 inherited from Node2D, 16 inherited from CanvasItem, 10 inherited from Node. A malformed value is always an **error**; a value that is merely outside a bound is an error only where Godot's setter refuses it, and a **warning** where only the property's inspector hint states the bound (ADR-0032).

| Property | Accepts | Out of range |
| --- | --- | --- |
| `collision_enabled` | true or false |  |
| `collision_visibility_mode` | enum 0-2 (DEFAULT/FORCE_SHOW/FORCE_HIDE) | warning |
| `enabled` | true or false |  |
| `navigation_enabled` | true or false |  |
| `navigation_visibility_mode` | enum 0-2 (DEFAULT/FORCE_SHOW/FORCE_HIDE) | warning |
| `occlusion_enabled` | true or false |  |
| `physics_quadrant_size` | integer >= 1 | error below |
| `rendering_quadrant_size` | integer >= 1 | error below |
| `tile_map_data` | PackedByteArray(…), its base64 body PackedByteArray("…"), Array[int]([…]) or […] |  |
| `tile_set` | null, SubResource("id"), ExtResource("id") or Resource("path") |  |
| `use_kinematic_bodies` | true or false |  |
| `x_draw_order_reversed` | true or false |  |
| `y_sort_origin` | integer |  |

| Rule | Reports | Severity |
| --- | --- | --- |
| `binary-resource-reference` (all nodes) | `binary-resource-reference` | info |
| `valid-canvasitem-clip-ancestry` (type-family match) | `canvasitem-ancestor-clips-children` | warning |
|  | `canvasitem-ancestor-is-canvasgroup` | warning |
| `valid-tilemaplayer` | `tilemaplayer-requires-tileset` | info |
|  | `tilemaplayer-invalid-tile-data` | error |
<!-- lint:end -->

`enabled` and `collision_enabled` fall back to `true` when absent or unparseable,
`collision_visibility_mode` to 0 and `physics_quadrant_size` to 16. `tile_set` passes through as
the raw reference string, so a dangling reference draws no tiles. Malformed
`tile_map_data` warns and drops every cell, leaving an empty layer.

## Known limitations

- **Approximated** With Play shaders off, the previewer holds the frame while Godot's editor keeps playing.
- **Approximated** Random starts can differ from Godot because Godot seeds each cell
  with the layer's ObjectID, which depends on creation order.
