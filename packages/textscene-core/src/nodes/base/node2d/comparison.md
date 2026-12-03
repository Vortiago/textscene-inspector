---
type: Node2D
category: 2D
status: linter-only
fixture: unit-area2d.tscn
image: unit-area2d
visual: false
renders_as: a transform-only THREE.Group
---

# Node2D

The base of 2D transform objects: a position, rotation, scale, skew and draw-order Z, with no pixels of its own. The previewer maps it to a `<group>` and draws its children inside. Here the root Node2D is bare, so both frames are blank.

## Linting

<!-- lint:begin Node2D -->
Strict parsing format-checks these `Node2D` properties, plus 16 inherited from CanvasItem, 10 inherited from Node. A malformed value is always an **error**; a value that is merely outside a bound is an error only where Godot's setter refuses it, and a **warning** where only the property's inspector hint states the bound (ADR-0032).

| Property | Accepts | Out of range |
| --- | --- | --- |
| `global_position` | Vector2(x, y), or the Vector2i spelling Godot converts |  |
| `global_rotation` | float |  |
| `global_rotation_degrees` | float |  |
| `global_scale` | Vector2(x, y), or the Vector2i spelling Godot converts |  |
| `global_skew` | float |  |
| `global_transform` | Transform2D(6 floats) |  |
| `position` | Vector2(x, y), or the Vector2i spelling Godot converts |  |
| `rotation` | float |  |
| `rotation_degrees` | float |  |
| `scale` | Vector2(x, y), no (near-)zero component |  |
| `skew` | radians, -89.9° to 89.9° | warning |
| `transform` | Transform2D(6 floats) |  |

| Rule | Reports | Severity |
| --- | --- | --- |
| `binary-resource-reference` (all nodes) | `binary-resource-reference` | info |
| `valid-canvasitem-clip-ancestry` (type-family match) | `canvasitem-ancestor-clips-children` | warning |
|  | `canvasitem-ancestor-is-canvasgroup` | warning |
<!-- lint:end -->

`transform` takes priority when present. A malformed matrix warns and falls back to the discrete `position`, `rotation`, `scale` and `skew` path, which default to `(0, 0)`, `0`, `(1, 1)` and `0`. `z_index` falls back to `0`. The six `global_*` properties are never read by the lenient parser, so an authored `global_position` has no effect.

`top_level` makes the node a canvas root. It draws in canvas space, with a white inherited modulate, `z_index` accumulated from 0 and the viewport's own texture sampler defaults. A node whose direct parent is not a `CanvasItem` is a canvas root for the same reason and gets the same reset. Its parent still hides it, because visibility crosses the break in Godot too.

`texture_filter` and `texture_repeat` default to Parent. A textured item uses the value of its nearest ancestor that sets one, and otherwise the viewport default (`canvas_item.cpp:1625-1699`). The scene root takes the project settings `rendering/textures/canvas_textures/default_texture_filter` and `default_texture_repeat` (`editor_node.cpp:451-460`). A SubViewport takes its own `canvas_item_default_texture_filter` and `canvas_item_default_texture_repeat` (`viewport.cpp:3974-4017`). Sprite2D, AnimatedSprite2D, Polygon2D, CPUParticles2D, TileMapLayer and the texture painters of Controls sample with the result. A y-sorted item keeps the values of the containers it is lifted out of. The two anisotropic filters sample 4 taps whatever the project level, because the canvas binds the default samplers (`renderer_canvas_render_rd.cpp:460`, `material_storage.cpp:1291`). three skips anisotropy under a nearest magnification filter, so `viewportAnisotropy.ts` writes the 4 taps onto the GPU texture, for Nearest with Mipmaps and Anisotropic too. The `sprite2d-texture-filter-nearest-anisotropic` golden pins this.

`clip_children` CLIP_ONLY (1) and CLIP_AND_DRAW (2) clip the children of the item to its drawn pixels. The item draws its children into a copy of the canvas. It then draws itself over the frame, with the colour of that copy under its own alpha (`renderer_canvas_render_rd.cpp:2096-2111`). CLIP_AND_DRAW draws the item into the copy first. The item draws after its children (`renderer_canvas_cull.cpp:471-484`). The `clip-children-only`, `clip-children-and-draw`, `clip-children-soft-mask` and `clip-children-material` goldens pin this.

Its CanvasItemMaterial blend applies to the copy and not to the masked draw. A CLIP_ONLY owner with a ShaderMaterial masks through its own shader, whose `hint_screen_texture` reads the copy (`renderer_canvas_render_rd.cpp:2207-2216`). The `clip-children-shader` golden pins this. A group inside a group draws plain (`renderer_canvas_render_rd.cpp:812-813`). An item with no commands has no group (`renderer_canvas_cull.cpp:462`), so its `show_behind_parent` children draw once, first, then the item, then its other children. A TileMapLayer draws its tiles as child canvas items (`tile_map_layer.cpp:349`), so it has no group and its children draw over the tiles. The `clip-children-tile-map-layer` golden pins this. A GPUParticles2D always has its particles command (`gpu_particles_2d.cpp:728`), so it keeps its group with no particle shown. The `clip-children-gpu-particles-2d` golden pins this. A clipping owner among them groups and masks. Each group copies the canvas as drawn up to its place among those children. Its owner draws before the other children of the inert owner. The `clip-children-nested-inert`, `clip-children-nested-behind-order`, `clip-children-behind-owner`, `clip-children-behind-groups` and `clip-children-nested-boundary` goldens pin this. A CanvasGroup ignores `clip_children` (`canvas_item.cpp:1741-1744`).

A Control child of a Node2D owner draws into the owner's group, as a Node2D child does. The `clip-children-node2d-control-child` golden pins this.

With y-sort on, the owner's group holds no child (`renderer_canvas_cull.cpp:437-469`): CLIP_ONLY draws nothing and CLIP_AND_DRAW draws the owner, with the child plain. The `clip-children-ysort` golden pins this.

## Known limitations

- **Screen read in a clip** A CLIP_AND_DRAW owner or a clipped child with a screen-reading shader
  draws without it, where Godot binds the canvas as drawn before the group (`renderer_canvas_render_rd.cpp:430`, #2272).
