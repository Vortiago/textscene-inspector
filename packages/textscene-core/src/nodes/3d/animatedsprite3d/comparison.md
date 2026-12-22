---
type: AnimatedSprite3D
category: 3D
status: limitation
fixture: unit-animated-sprite-3d.tscn
image: unit-animated-sprite-3d
renders_as: the authored SpriteFrames frame on a textured quad
---

# AnimatedSprite3D

AnimatedSprite3D plays a `SpriteFrames` animation on a quad in 3D space. The previewer shows the authored frame and keeps it still.

The quad uses the same placement, texture filter, lighting, modulate and instance materials as
Sprite3D. An AtlasTexture frame draws its region with the sheet's UVs. The children keep their
transforms when no frame draws.

## Linting

<!-- lint:begin AnimatedSprite3D -->
Strict parsing format-checks these `AnimatedSprite3D` properties, plus 20 inherited from SpriteBase3D, 18 inherited from GeometryInstance3D, 1 inherited from VisualInstance3D, 17 inherited from Node3D, 10 inherited from Node. A malformed value is always an **error**; a value that is merely outside a bound is an error only where Godot's setter refuses it, and a **warning** where only the property's inspector hint states the bound (ADR-0032). `AnimatedSprite3D` also REFUSES `playing` outright.

| Property | Accepts | Out of range |
| --- | --- | --- |
| `animation` | quoted string or &"name" |  |
| `autoplay` | quoted string, or the &"…" StringName or NodePath("…") it converts |  |
| `frame` | integer >= 0 | error below |
| `frame_progress` | float |  |
| `speed_scale` | float |  |
| `sprite_frames` | null, SubResource("id"), ExtResource("id") or Resource("path") |  |
| `playing` | **not available on this type** |  |

| Rule | Reports | Severity |
| --- | --- | --- |
| `binary-resource-reference` (all nodes) | `binary-resource-reference` | info |
| `valid-node3d-visibility` (type-family match) | `valid-node3d-visibility` | error |
| `valid-geometryinstance3d-visibility-range` (type-family match) | `geometryinstance3d-visibility-range-end-before-begin` | warning |
|  | `geometryinstance3d-visibility-range-begin-fade-without-margin` | warning |
|  | `geometryinstance3d-visibility-range-end-fade-without-margin` | warning |
| `valid-animatedsprite3d-properties` | `animatedsprite3d-requires-spriteframes` | warning |
|  | `animatedsprite3d-animation-no-spriteframes` | error |
|  | `animatedsprite3d-frame-no-spriteframes` | error |
|  | `animatedsprite3d-frame-reset` | error |
|  | `animatedsprite3d-frame-past-end` | error |
<!-- lint:end -->

The lenient parser uses the Sprite3D defaults for inherited properties, including `pixel_size` 0.01,
`axis` Z and opaque white `modulate`. The renderer applies `sprite_frames`, `animation` and `frame`
in file order. A frame index past the end takes the last frame. If the animation is missing or the
frame slot is empty, the previewer draws no quad.

## Known limitations

- **Approximated** The previewer cuts alpha-to-coverage edges at alpha 0.5 with `msaa_3d` disabled, where Godot's driver sets the one-sample mask.
- **Approximated** With `msaa_3d` enabled, `ALPHA_TO_COVERAGE_AND_TO_ONE` stores the ramped alpha where Godot stores 1, so a transparent background shows the edge fainter.
- **Approximated** `ALPHA_HASH` keeps about the same share of pixels as Godot with a pattern that varies by GPU (`scene_forward_aa_inc.glsl:3-39`).
