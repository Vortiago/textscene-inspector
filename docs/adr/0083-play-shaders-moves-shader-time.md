# Play shaders moves shader time

- Status: Accepted.
- Related: ADR-0072 (Godot's shaders are one module that imports only three), ADR-0076 (Godot's shaders run through one transpiler).

## Context

`TIME` is the shader time in seconds. Godot adds the frame's step to it before each frame draws, in a double, and wraps it at the project setting `rendering/limits/time/time_rollover_secs`, 3600 by default (`renderer_compositor_rd.cpp:108`, `rasterizer_gles3.cpp:97`, `rendering_server.cpp:3700`). It is one clock for every shader. An AnimationPlayer keeps its own playhead (`animation_mixer.cpp:1001`) and never reads or sets `TIME`. An animation acts on a shader only through a key on a shader uniform.

Godot's editor redraws a `TIME` shader every frame (`renderer_canvas_render_rd.cpp:913`, `render_forward_clustered.cpp:619`) and has no switch to stop it. A moving shader makes a scene harder to inspect and keeps the view drawing.

## Decision

**Each view has one `TIME` for all its shaders and animated tiles. The 2D and 3D editor views advance it only while `playShaders` (Display > Play shaders) is on. The In-game view always advances it.**

- `ShaderClock` (`shaders/time/shaderClock.ts`) ports Godot's sum and wrap: `advance(step)` adds the step and wraps it with `%`, which is Godot's `Math::fmod` for doubles.
- `CanvasShaderTime` keeps one `ShaderClock` per renderer and advances it once per frame. Each view mounts one canvas, so this is one `TIME` per view.
- `ShaderTimeFrame` passes the frame's step while `useViewShow().playShaders` is on, and 0 while it is off, so the clock holds its value.
- `playShaders` is on in `DEFAULT_SHOW`, so a renderer page with no Display menu moves `TIME` as Godot does. The previewer opens with it off (`PREVIEWER_SHOW`), and its Display menu keeps the user's choice.
- `playShaders` is on in `RUNNING_GAME_SHOW`, so the running game moves `TIME` as Godot's does (`renderer_compositor_rd.cpp:111`), whatever the toolbar holds.
- Each particle emitter, CPU or GPU, 2D or 3D, steps on from its settled pose by the frame's `TIME` step, as Godot's editor steps every emitting system each frame (`particles_storage.cpp:1565-1584`, `cpu_particles_3d.cpp:691-713`). A frame that holds or sets `TIME` runs no step.
- Godot selects the tile frame with the same clock that supplies shader `TIME` (`tile_map_layer.cpp:2704-2722`, `renderer_canvas_render_rd.cpp:2879-2886`).
  Each tile run reads the view's `TIME` before its canvas draws, including in a SubViewport.
  A frame change replaces the cell's rectangle in the run and rewrites the run's records. The geometry and instance count stay fixed.
- The Animation tab and AnimatedTexture players (ADR-0120) have independent clocks.
- A plain three.js app calls `ShaderClock` itself and writes its `time` to the material, as `writeSkyBindings` takes it.

## Consequences

- The previewer's editor views open with `TIME` at 0 and hold it, so a screenshot of the editor is repeatable. Godot's editor moves it.
- Play shaders off holds `TIME` at the value it reached, and on carries on from there.
- A mode switch mounts a new renderer, so `TIME` starts at 0 again. Godot keeps one clock across its editor tabs.
- The In-game view runs from the moment it mounts. A reference capture pins `TIME` at zero by default or at the requested `--time`.
- A random start offsets each cell by a fraction of the loop, even at `TIME` zero.
  Godot seeds that fraction with the cell's local position and the layer's ObjectID, which depends on creation order.
  The previewer substitutes a hash of the layer path. All rows share that path, and a reload preserves the pattern.
- A capture's pin (`pinShaderTime`) sets `TIME`, which Godot's clock never does. A pin that moves `TIME` bakes a `TIME` sky's radiance again (`restartSkyClock`), even to an earlier `TIME`. Otherwise `TIME` only advances, holds or wraps, and the radiance follows it with Godot's step check (`sky.cpp:1031`).
- The sky value check compares `TIME` with Godot at 0, at 4/3 s and past the rollover. It runs Godot with `--fixed-fps` and the physics jitter fix off, because the jitter fix shortens some steps to meet the physics ticks. The previewer's steps come from its own frames, so the check feeds both clocks the same steps.
