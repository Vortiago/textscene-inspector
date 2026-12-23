---
type: Camera3D
category: 3D
renders_as: Godot's editor frustum gizmo, drawn for every camera
---

# Camera3D

An authored viewpoint that draws nothing at runtime, and whose attributes set the exposure and the depth of field of what it sees.

## Gizmo

<!-- compare: image=unit-camera3d status=done fixture=unit-camera3d.tscn -->

Godot draws nothing for a camera at runtime. The previewer matches that, so a capture with the Gizmos toggle off shows no camera in either image. With the toggle on, the previewer draws Godot's editor gizmo (`camera_3d_gizmo_plugin.cpp`) for every camera, faint while the camera is not selected (ADR-0056). Godot's billboard icon marks the origin. The gizmo sits on the node, and it takes the aspect of the viewport that holds the camera.

## Depth of field

<!-- compare: image=unit-camera-attributes-dof-far status=done fixture=unit-camera-attributes-dof-far.tscn -->

`dof_blur_far_enabled` at distance 8 and transition 6 over boxes at four depths. The boxes past the distance blur, and the emissive sparks spread to hexagons, as in Godot. Godot's `bokeh_dof.glsl` runs through the shader package for every shape and quality, near and far blur, a physical camera's lens and an orthogonal camera. The project's `depth_of_field_bokeh_shape` and `depth_of_field_bokeh_quality` choose the passes. A viewport with a transparent background draws no blur, as in Godot.

## Linting

<!-- lint:begin Camera3D -->

Strict parsing format-checks these `Camera3D` properties, plus 17 inherited from Node3D, 10 inherited from Node. A malformed value is always an **error**; a value that is merely outside a bound is an error only where Godot's setter refuses it, and a **warning** where only the property's inspector hint states the bound (ADR-0032).

| Property           | Accepts                                                        | Out of range                                   |
| ------------------ | -------------------------------------------------------------- | ---------------------------------------------- |
| `attributes`       | null, SubResource("id"), ExtResource("id") or Resource("path") |                                                |
| `compositor`       | null, SubResource("id"), ExtResource("id") or Resource("path") |                                                |
| `cull_mask`        | 32-bit layer mask (layers 1-32)                                |                                                |
| `current`          | true or false                                                  |                                                |
| `doppler_tracking` | enum 0-2 (DISABLED/IDLE_STEP/PHYSICS_STEP)                     | warning                                        |
| `environment`      | null, SubResource("id"), ExtResource("id") or Resource("path") |                                                |
| `far`              | float >= 0.01                                                  | warning below                                  |
| `fov`              | float 1-179                                                    | error                                          |
| `frustum_offset`   | Vector2(x, y), or the Vector2i spelling Godot converts         |                                                |
| `h_offset`         | float                                                          |                                                |
| `keep_aspect`      | enum 0-1 (KEEP_WIDTH/KEEP_HEIGHT)                              | warning                                        |
| `near`             | float >= 0.001                                                 | warning below                                  |
| `projection`       | enum 0-2 (PERSPECTIVE/ORTHOGONAL/FRUSTUM)                      | error                                          |
| `size`             | float >= 0.001                                                 | error at or below 0.00001, warning below 0.001 |
| `v_offset`         | float                                                          |                                                |

| Rule                                            | Reports                            | Severity |
| ----------------------------------------------- | ---------------------------------- | -------- |
| `binary-resource-reference` (all nodes)         | `binary-resource-reference`        | info     |
| `valid-node3d-visibility` (type-family match)   | `valid-node3d-visibility`          | error    |
| `valid-camera3d-properties` (type-family match) | `camera3d-multiple-current`        | info     |
|                                                 | `camera3d-invalid-clipping-planes` | error    |
|                                                 | `camera3d-zero-depth-range`        | warning  |

<!-- lint:end -->

The numeric keys (`size`, `h_offset`, `v_offset`, `frustum_offset`) warn and fall back to Godot's defaults through `floatOr` and `vec2Or`, and `cull_mask` and `doppler_tracking` to `1048575` and `0`. `projection` and `keep_aspect` silently treat any unrecognised value as the default. `current` reads every spelling a BOOL slot converts, so `1` makes the camera current. Text no BOOL slot reads leaves the camera inactive without a warning.

## Preview

The Inspector's **Preview** checkbox draws the viewport through the camera, as Godot's does, also for a camera inside a SubViewport. As in Godot, navigation is off during the preview, and the editor camera keeps its pose until the preview ends. A host starts the same preview with the view's `camera` option. `camera: null` ends it, and the editor camera keeps the pose it had before, as in Godot. A path that names no Camera3D once the loads end rejects the view's `settled`.

## Current camera

The In-game mode draws each viewport through its current Camera3D, as Godot's `Viewport` holds it.
In that mode the Cameras tab marks the current camera of each viewport, and a click runs
`make_current`. In the 3D view the tab previews a camera as Godot's editor does, and the current
camera of the game stays where it was.

- A camera that enters claims its viewport when it is `current` or the first camera there (`camera_3d.cpp:189-191`). So the last `current` camera in the tree wins, else the first.
- A host's `make_current`, `clear_current(enable_next)`, `set_current` and `set('current')` move it as Godot's do (`camera_3d.cpp:352-383`).
- `clear_current` passes the viewport to the next camera that entered it (`viewport.cpp:4609-4623`).
- `clear_current(false)` leaves the viewport with no camera, so the viewport draws the clear colour.
- The 3D mode keeps the editor camera, unless the view's `camera` option previews a Camera3D.

## Physical lens

A Camera3D takes its field of view and clipping planes from its CameraAttributesPhysical.
In a scene file or an inherited scene, writing `fov`, `near` or `far` after `attributes` replaces that value.
The camera converts the focal length, field of view and clipping planes as FLOAT setter arguments.
A String contributes its numeric prefix. A bool contributes 1 or 0.
A value outside 1 to 179 degrees leaves the preceding field of view in place (`variant.h:380-396`, `camera_3d.cpp:725`).
Assigning CameraAttributesPhysical again sets all three values. Assigning CameraAttributesPractical or `null` preserves them.
The camera renders with the authored `keep_aspect` and projection mode. A physical assignment sets the editor gizmo
to Keep Height until the next `keep_aspect` write (`camera_3d.cpp:568`, `camera_3d_gizmo_plugin.cpp:185-220`). Orthogonal and frustum projections keep their
`size`, and a frustum keeps its offset (`camera_3d.cpp:102-117`, `:532-591`).
A perspective camera can draw with positive near and far planes in reverse order. An orthogonal camera also accepts signed planes. An orthogonal camera lights each point with the view to that point, as Godot does: `in-game-orthographic-lighting` shows the specular light across a flat floor.
A frustum requires its far plane to follow its near plane (`projection.cpp:260-275`, `:344-354`, `:367`).

Godot stores a node `fov = nan` and draws no geometry in the physical-camera fixture.
The preview uses the finite default of 75 degrees. A nonfinite physical focal length or clipping plane takes its drawable default
after conversion to the camera’s single-precision field.

## Host camera fields

The details panel and the host's `get` read the last write to each camera field, its file value or its class default.
The drawn camera also resolves its attributes. A host keeps the latest `attributes` write.
Two host writes, Physical then Practical or null, can return the drawn camera to its file lens.

## Exposure and Environment

A valid `attributes` replaces the exposure of the world while the world renders through that camera (`renderer_scene_cull.cpp`). The WorldEnvironment sheet lists what the exposure scales. A valid `environment` replaces the Environment of the world the same way (`renderer_scene_cull.cpp:3594-3597`).

A SubViewport that shares a world draws with the exposure and the Environment of its own camera (`renderer_scene_cull.cpp:2707`, `:3562-3565`, `:3594-3597`). Where the camera holds none, it draws with those of the world. Two viewports of one world so draw one frame with two backgrounds, two ambients, two fogs, two tone curves and two exposures.

The radiance of a sky that two such viewports draw is baked once, at the exposure of the first. The Sky sheet gives the rule.

## Known limitations

- **Not drawn** No view draws through a camera inside an instanced GLB, though the node has its imported values (#2787).
- **Approximated** `depth_of_field_bokeh_use_jitter` draws a random sample offset on both sides, so no two frames match and no golden pins it.
- **Editor only** The frustum gizmo and the icon appear only in Godot's editor, and here they draw for every camera when the Gizmos toggle is on.
