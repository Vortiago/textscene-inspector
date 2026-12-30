---
type: CPUParticles2D
category: 2D
fixture: unit-cpuparticles2d.tscn
image: unit-cpuparticles2d
renders_as: one merged quad mesh holding a settled particle pose
---

# CPUParticles2D

CPUParticles2D is Godot's CPU-simulated emitter. The previewer settles a port of the
engine's own simulation, PCG32 generator included. It draws the result as one
merged quad mesh. While Play shaders is on, and always in the In-game view, it steps the
pose on each frame, as Godot's editor does. A texture that is set but fails to load draws white
quads of 1 by 1 pixel, as Godot does (`cpu_particles_2d.cpp:1288-1291`). Godot's loader leaves
a property that names a missing file null (`resource_format_text.cpp:146-154`, `:288-289`).

## AtlasTexture
<!-- compare: image=unit-particles-2d-atlas-texture status=done fixture=unit-particles-2d-atlas-texture.tscn -->

An AtlasTexture draws its region on each particle (`cpu_particles_2d.cpp:197-204`). The left particle is
a CPUParticles2D and the right one a GPUParticles2D.

## Emission shapes
<!-- compare: image=unit-cpuparticles2d-emission-shapes status=done fixture=unit-cpuparticles2d-emission-shapes.tscn -->

Point, Sphere, Sphere Surface and Rectangle side by side. With `use_fixed_seed` and
`preprocess` set, every particle lands where Godot's does.

## Curves
<!-- compare: image=unit-cpuparticles2d-curves status=done fixture=unit-cpuparticles2d-curves.tscn -->

The `min`, `max` and `curve` parameter mechanism, on `scale_amount` and `angle`.

## Split scale
<!-- compare: image=unit-cpuparticles2d-split-scale status=done fixture=unit-cpuparticles2d-split-scale.tscn -->

`split_scale` swaps the `scale_amount` curve for `scale_curve_x` and `scale_curve_y`, so a quad
stretches on one axis alone.

## Colour ramps
<!-- compare: image=unit-cpuparticles2d-color-ramp status=done fixture=unit-cpuparticles2d-color-ramp.tscn -->

`color_ramp` fades each particle by age, and `color_initial_ramp` picks one colour at
birth.

## local_coords
<!-- compare: image=unit-cpuparticles2d-local-coords status=done fixture=unit-cpuparticles2d-local-coords.tscn -->

A scaled emitter's particles do not scale with it by default, in Godot as here.

## Normal map
<!-- compare: image=unit-cpuparticles2d-normal-map status=done fixture=unit-cpuparticles2d-normal-map.tscn -->

A CanvasTexture's `normal_texture` and `specular_texture` shade the particles under PointLight2D and
DirectionalLight2D, and its own `texture_filter` and `texture_repeat` win over the emitter's. A
particle's own `angle` does not turn the normal. With `local_coords = false`, the default, Godot
draws the particles at the canvas transform (`renderer_canvas_cull.cpp:267`). So the emitter's
rotation does not turn the normal either, and Global stays lit from the right. Local turns it with the emitter.


## No preprocess
<!-- compare: image=unit-cpuparticles2d-unpreprocessed status=done fixture=unit-cpuparticles2d-unpreprocessed.tscn particles=0.95 -->

An emitter that authors no `preprocess` names no instant, so the previewer picks
**one `lifetime`**, where a continuous emitter reaches steady state. It halves that
for a `one_shot` burst, so the burst is caught mid-flight. This fixture's lifetime is
`0.95 s`, and both images show that instant. The Godot image comes from
`pnpm ref:godot … --particles 0.95`. Godot holds `speed_scale` at 1 through that advance,
so the instant is the same at any `speed_scale`.

## emitting = false
<!-- compare: image=unit-cpuparticles2d-not-emitting status=done fixture=unit-cpuparticles2d-not-emitting.tscn -->

Godot draws nothing for an emitter that is neither active nor emitting, and neither does
the previewer. An empty frame here is the correct frame.

## Canvas template

The emitter draws its particles as one multimesh through the canvas template, as Godot does
(`cpu_particles_2d.cpp:1293`). Each particle's custom data picks its flipbook cell in the shader.

## Linting

<!-- lint:begin CPUParticles2D -->
Strict parsing format-checks these `CPUParticles2D` properties, plus 12 inherited from Node2D, 16 inherited from CanvasItem, 10 inherited from Node. A malformed value is always an **error**; a value that is merely outside a bound is an error only where Godot's setter refuses it, and a **warning** where only the property's inspector hint states the bound (ADR-0032).

| Property | Accepts | Out of range |
| --- | --- | --- |
| `amount` | integer 1-1000000 | error below, warning above |
| `angle_curve` | null, SubResource("id"), ExtResource("id") or Resource("path") |  |
| `angle_max` | float |  |
| `angle_min` | float |  |
| `angular_velocity_curve` | null, SubResource("id"), ExtResource("id") or Resource("path") |  |
| `angular_velocity_max` | float |  |
| `angular_velocity_min` | float |  |
| `anim_offset_curve` | null, SubResource("id"), ExtResource("id") or Resource("path") |  |
| `anim_offset_max` | float 0-1 | warning |
| `anim_offset_min` | float 0-1 | warning |
| `anim_speed_curve` | null, SubResource("id"), ExtResource("id") or Resource("path") |  |
| `anim_speed_max` | float |  |
| `anim_speed_min` | float |  |
| `color` | Color(r, g, b, a), or the colour string or int it converts |  |
| `color_initial_ramp` | null, SubResource("id"), ExtResource("id") or Resource("path") |  |
| `color_ramp` | null, SubResource("id"), ExtResource("id") or Resource("path") |  |
| `damping_curve` | null, SubResource("id"), ExtResource("id") or Resource("path") |  |
| `damping_max` | float >= 0 | warning below |
| `damping_min` | float >= 0 | warning below |
| `direction` | Vector2(x, y), or the Vector2i spelling Godot converts |  |
| `draw_order` | enum 0-1 (INDEX/LIFETIME) | warning |
| `emission_colors` | PackedColorArray(r, g, b, a, …) |  |
| `emission_normals` | PackedVector2Array(x, y, …) |  |
| `emission_points` | PackedVector2Array(x, y, …) |  |
| `emission_rect_extents` | Vector2(x, y), or the Vector2i spelling Godot converts |  |
| `emission_ring_inner_radius` | float |  |
| `emission_ring_radius` | float |  |
| `emission_shape` | enum 0-6 (POINT/SPHERE/SPHERE_SURFACE/RECTANGLE/POINTS/DIRECTED_POINTS/RING) | error |
| `emission_sphere_radius` | float 0.01-128 | warning |
| `emitting` | true or false |  |
| `explosiveness` | float 0-1 | warning |
| `fixed_fps` | integer 0-1000 | warning |
| `fract_delta` | true or false |  |
| `gravity` | Vector2(x, y), or the Vector2i spelling Godot converts |  |
| `hue_variation_curve` | null, SubResource("id"), ExtResource("id") or Resource("path") |  |
| `hue_variation_max` | float -1-1 | warning |
| `hue_variation_min` | float -1-1 | warning |
| `initial_velocity_max` | float >= 0 | warning below |
| `initial_velocity_min` | float >= 0 | warning below |
| `lifetime` | float >= 0.01 | error at or below 0, warning below 0.01 |
| `lifetime_randomness` | float 0-1 | warning |
| `linear_accel_curve` | null, SubResource("id"), ExtResource("id") or Resource("path") |  |
| `linear_accel_max` | float |  |
| `linear_accel_min` | float |  |
| `local_coords` | true or false |  |
| `one_shot` | true or false |  |
| `orbit_velocity_curve` | null, SubResource("id"), ExtResource("id") or Resource("path") |  |
| `orbit_velocity_max` | float |  |
| `orbit_velocity_min` | float |  |
| `particle_flag_align_y` | true or false |  |
| `preprocess` | float >= 0 | warning below |
| `radial_accel_curve` | null, SubResource("id"), ExtResource("id") or Resource("path") |  |
| `radial_accel_max` | float |  |
| `radial_accel_min` | float |  |
| `randomness` | float 0-1 | warning |
| `scale_amount_curve` | null, SubResource("id"), ExtResource("id") or Resource("path") |  |
| `scale_amount_max` | float >= 0 | warning below |
| `scale_amount_min` | float >= 0 | warning below |
| `scale_curve_x` | null, SubResource("id"), ExtResource("id") or Resource("path") |  |
| `scale_curve_y` | null, SubResource("id"), ExtResource("id") or Resource("path") |  |
| `seed` | integer 0-4294967295 | warning |
| `speed_scale` | float 0-64 | warning |
| `split_scale` | true or false |  |
| `spread` | float 0-180 | warning |
| `tangential_accel_curve` | null, SubResource("id"), ExtResource("id") or Resource("path") |  |
| `tangential_accel_max` | float |  |
| `tangential_accel_min` | float |  |
| `texture` | null, SubResource("id"), ExtResource("id") or Resource("path") |  |
| `use_fixed_seed` | true or false |  |

| Rule | Reports | Severity |
| --- | --- | --- |
| `binary-resource-reference` (all nodes) | `binary-resource-reference` | info |
| `valid-canvasitem-clip-ancestry` (type-family match) | `canvasitem-ancestor-clips-children` | warning |
|  | `canvasitem-ancestor-is-canvasgroup` | warning |
| `valid-cpuparticles2d-properties` | `cpuparticles2d-non-finite-param-bound` | info |
|  | `cpuparticles2d-param-min-above-max` | warning |
<!-- lint:end -->

Where strict rejects a value, the lenient parser substitutes Godot's constructor
default. `lifetime` reads as `1.0`, `spread` as `45.0`, a malformed `gravity` as
`Vector2(0, 980)` and an out-of-range `emission_shape` as `POINT`. An `amount` below `1`
reads as the default `8` (`cpu_particles_2d.cpp:68`). `draw_order` is not range-checked, since Godot's setter accepts any int
and reads everything but `1` as `Index`.

A `_min` above its `_max` loads as Godot's paired setters leave it. The key the file lists last wins,
so `angle_min = 5` then `angle_max = 2` gives a range of 2 to 2. A pair with one key written moves
the default of the other: `scale_amount_min = 3` gives 3 to 3 (`cpu_particles_2d.cpp:352-376`).
A bound that is `inf` or `nan` is not read: the previewer keeps the default for it, and
`cpuparticles2d-non-finite-param-bound` reports it. Godot loads the non-finite value.

## Known limitations

- **Approximated** With Play shaders off, the editor holds the emitter where Godot's editor runs it,
  at Godot's own `preprocess` moment or else at the window above.
- **Approximated** An emitter without `use_fixed_seed` takes a fixed constant seed, so its
  particles sit in plausible places where Godot randomises them on every run.
- **Needs runtime** A RING particle sits elsewhere than in Godot, whose process-wide generator
  (`scene/2d/cpu_particles_2d.cpp:953-956`) `SceneTree` seeds from the clock (`scene/main/scene_tree.cpp:2038`).
- **Needs runtime** With several `emission_points`, a particle takes another point than in Godot,
  where the same clock-seeded generator picks it (`scene/2d/cpu_particles_2d.cpp:936`).
