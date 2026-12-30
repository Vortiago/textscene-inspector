---
type: GPUParticles2D
category: 2D
status: unreviewed
fixture: unit-gpuparticles2d.tscn
image: unit-gpuparticles2d
renders_as: the texture quad at every particle, in a settled pose
---

# GPUParticles2D

GPUParticles2D is Godot's GPU-simulated 2D emitter. The previewer settles the same port of the engine's particle shader as GPUParticles3D. With Play shaders on or in the In-game view, it steps active emitters in view. It draws the `texture` quad at every live particle, in the canvas batch of the node. Without a `texture` the quad is 1 by 1 pixel (`gpu_particles_2d.cpp:612-614`). An AtlasTexture draws its region (`gpu_particles_2d.cpp:702-709`), as the CPUParticles2D sheet shows.

## Linting

<!-- lint:begin GPUParticles2D -->
Strict parsing format-checks these `GPUParticles2D` properties, plus 12 inherited from Node2D, 16 inherited from CanvasItem, 10 inherited from Node. A malformed value is always an **error**; a value that is merely outside a bound is an error only where Godot's setter refuses it, and a **warning** where only the property's inspector hint states the bound (ADR-0032).

| Property | Accepts | Out of range |
| --- | --- | --- |
| `amount` | integer 1-1000000 | error below, warning above |
| `amount_ratio` | float 0-1 | warning |
| `collision_base_size` | float >= 0 | warning below |
| `draw_order` | enum 0-2 (INDEX/LIFETIME/REVERSE_LIFETIME) | warning |
| `emitting` | true or false |  |
| `explosiveness` | float 0-1 | warning |
| `fixed_fps` | integer 0-1000 | warning |
| `fract_delta` | true or false |  |
| `interp_to_end` | float 0-1 | error |
| `interpolate` | true or false |  |
| `lifetime` | float >= 0.01 | error at or below 0, warning below 0.01 |
| `local_coords` | true or false |  |
| `one_shot` | true or false |  |
| `preprocess` | float >= 0 | warning below |
| `process_material` | null, SubResource("id"), ExtResource("id") or Resource("path") |  |
| `randomness` | float 0-1 | warning |
| `seed` | integer 0-4294967295 | warning |
| `speed_scale` | float 0-64 | warning |
| `sub_emitter` | NodePath("path/to/node") |  |
| `texture` | null, SubResource("id"), ExtResource("id") or Resource("path") |  |
| `trail_enabled` | true or false |  |
| `trail_lifetime` | float >= 0.01 | error below 0.00999, warning below 0.01 |
| `trail_section_subdivisions` | integer 1-1024 | error |
| `trail_sections` | integer 2-128 | error |
| `use_fixed_seed` | true or false |  |
| `visibility_rect` | Rect2(x, y, w, h), or the Rect2i spelling Godot converts |  |

| Rule | Reports | Severity |
| --- | --- | --- |
| `binary-resource-reference` (all nodes) | `binary-resource-reference` | info |
| `valid-canvasitem-clip-ancestry` (type-family match) | `canvasitem-ancestor-clips-children` | warning |
|  | `canvasitem-ancestor-is-canvasgroup` | warning |
| `valid-gpuparticles2d-process-material` | `gpuparticles2d-missing-process-material` | warning |
<!-- lint:end -->

The lenient parser reads the Node2D base, the `texture` and `process_material` references, the emitter keys, `visibility_rect`, `draw_order`, the trail keys, `collision_base_size` and `sub_emitter`. Where strict rejects a value, the lenient parser takes the node constructor's default. `draw_order` only warns out of range, since its setter takes any int and only the inspector hint bounds it.

## Particle draw

The settled pose sits at the same moment as a GPUParticles3D. It uses Godot's own `preprocess` moment, else one `lifetime`, halved for a `one_shot`. `speed_scale` never moves the pose, because the engine's settle runs at a speed scale of 1. The emitter steps a ParticleProcessMaterial, a ShaderMaterial of `shader_type particles`, or Godot's default particles shader, as the 3D sheet says.

The canvas tests the transformed `visibility_rect` against the view, including its border (`renderer_canvas_cull.cpp:259`). The default is `Rect2(-100, -100, 200, 200)`. The pose holds outside all views. The emitter resumes when the rectangle returns. Once emission stops, the same lifetime and restart rules apply as for GPUParticles3D.

The viewport's `canvas_cull_mask` must overlap the `visibility_layer` of the emitter and each parent canvas item. Each can match a different bit (`renderer_canvas_cull.cpp:115,310`). In `unit-gpuparticles2d-visibility-layers.tscn`, changing `Screen:canvas_cull_mask` from 3 to 5 switches which emitter draws. A mask of 6 excludes their parent.

The copy writes each particle's first two transform rows, its colour and its custom data, as Godot's 2D copy does (`particles_copy.glsl:216-222`). With `local_coords` false the particles simulate in the canvas, and the copy draws them back through the inverse of the node's global transform. A rotated or scaled emitter therefore spawns where it sits, and its particles keep the canvas axes. With `local_coords` true the particles turn and scale with the node.

`draw_order` draws by index, by lifetime or by reverse lifetime, from the system phase. A CanvasItemMaterial with `particles_animation` picks the flipbook cell from each particle's custom data. A `material` that is a ShaderMaterial of `shader_type canvas_item` shades every particle, and reads `INSTANCE_CUSTOM` and the particle colour in `COLOR`.

With `trail_enabled` each particle draws a ribbon of `trail_sections` sections of `trail_section_subdivisions` rows, as wide as the `texture` (`gpu_particles_2d.cpp:616-674`). The ribbon bends along the path of the particle through `trail_lifetime`, and turns to its velocity, as Godot's `set_trail_enabled` makes it. Each row takes the colour of its sections, and the whole ribbon takes the flipbook cell of its head.

A `sub_emitter` that names another GPUParticles2D takes the emissions of the parent's last settle step. A visible canvas item can supply that first batch even outside the view, when Godot adds its draw command (`renderer_canvas_cull.cpp:1796`). A parent that starts hidden or stopped leaves the target free to emit on its own.

With `clip_children`, the node keeps its clip group, since Godot always gives it the particles command (`gpu_particles_2d.cpp:728`). With no particle drawn yet, its children show nowhere.

## Known limitations

- **Approximated** With Play shaders off, the editor holds the emitter at the moment named above, where Godot's editor runs it.
- **Approximated** An emitter without `use_fixed_seed` takes a fixed constant seed, so its particles sit in plausible places where Godot randomises them on every run.
- **Approximated** `TIME` at the settle is the previewer's shader time (ADR-0083), so moving turbulence sits at another phase than in Godot.
- **Not supported** Particle collision with the canvas SDF of LightOccluder2D nodes does not run, and `collision_base_size` is not scaled by the texture size.
