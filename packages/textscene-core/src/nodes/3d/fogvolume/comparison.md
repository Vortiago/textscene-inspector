---
type: FogVolume
category: 3D
status: unreviewed
fixture: unit-fog-volume.tscn
image: unit-fog-volume
renders_as: density, scattering and emission added to the volumetric fog
---

# FogVolume

A FogVolume adds a local region of fog to the Environment's volumetric fog. A negative-density `FogMaterial` removes fog instead. The previewer runs each volume's fog shader through Godot's `volumetric_fog.glsl` over the froxels its shape covers. It adds the density, albedo and emission the shader writes (ADR-0100). It draws nothing where the Environment's volumetric fog is off.

A `FogMaterial` runs the fog shader Godot generates for it. A `ShaderMaterial` of `shader_type fog` runs its own shader, with its uniforms and textures. A fog shader that reads `TIME` redraws the fog each frame that `TIME` moves, as Godot does.

A `FogMaterial` `density_texture` shapes the density by its red channel. It can be a NoiseTexture3D or an ImageTexture3D, inline or saved as its own `.tres`. It can also be an image its import sidecar imports as a 3D texture. A float ImageTexture3D keeps a density above 1, as Godot does.

A `ShaderMaterial` fills the volume with Godot's default fog, as Godot does, when its shader is absent, `null` or unreadable. The same holds for a shader that fails to compile or is of another `shader_type` than `fog`. The shader can be inline, a `.tres` or a `.gdshader` file.

A `ShaderMaterial` saved as a `.tres` follows its shader in that file's own resource table.

## Gizmo

A volume draws the gizmo of Godot's editor, faint while unselected, the 12 edges of its box in the fog colour. Godot's source is `fog_volume_gizmo_plugin.cpp:92-125`.

- The ellipsoid, cone, cylinder and box shapes all draw the box of `size`, centred on the node.
- The WORLD shape draws no box and no icon, because it ignores the size.

The previewer draws no edit handles. Godot's billboard icon marks the origin of the other shapes, and the previewer draws it too.

## Linting

<!-- lint:begin FogVolume -->
Strict parsing format-checks these `FogVolume` properties, plus 1 inherited from VisualInstance3D, 17 inherited from Node3D, 10 inherited from Node. A malformed value is always an **error**; a value that is merely outside a bound is an error only where Godot's setter refuses it, and a **warning** where only the property's inspector hint states the bound (ADR-0032).

| Property | Accepts | Out of range |
| --- | --- | --- |
| `material` | null, SubResource("id"), ExtResource("id") or Resource("path") |  |
| `shape` | enum 0-4 (ELLIPSOID/CONE/CYLINDER/BOX/WORLD) | warning |
| `size` | Vector3(x, y, z), each >= 0 (>= 0.01 recommended; 1024 ceiling is or_greater, so unbounded above) | warning below |

| Rule | Reports | Severity |
| --- | --- | --- |
| `binary-resource-reference` (all nodes) | `binary-resource-reference` | info |
| `valid-node3d-visibility` (type-family match) | `valid-node3d-visibility` | error |
| `valid-fogvolume-size` | `fogvolume-size-ignored-for-world-shape` | info |
<!-- lint:end -->

The lenient parser clamps each negative `size` component to 0, as `set_size` does. It keeps an out-of-range `shape`, which then has no surface, and the default size for a malformed one.

## Known limitations

- **Editor only** The box draws at 0.3 alpha while unselected (`node_3d_editor_gizmos.cpp:919-920`) when the Gizmos toggle is on, which a capture keeps off.
- **Approximated** A fog shader whose `shader_type` comes from an `#include` or a macro draws the default fog, where Godot runs its fog shader.
- **Resource gap** An ImageTexture3D saved in a BPTC, ETC, EAC, ASTC or integer format leaves the density even.
- **Approximated** An imported 3D texture reads its source image, so its density differs slightly from Godot's Lossy or VRAM-compressed copy.
- **Approximated** A NoiseTexture3D `density_texture` over 65,536 texels (about 40x40x40) adds no fog until its first build lands in the worker, where Godot shapes the fog on its first frame (ADR-0101, #2328).
- **Shader missing** A fog `VisualShader` adds no fog, where Godot runs it.
- **Approximated** A fog shader that uses a feature the translator does not support draws Godot's default fog and logs a warning, where Godot runs the shader.
