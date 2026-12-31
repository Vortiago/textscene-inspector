# The render wait

The Godot capture harness calls `_await_rendered` in `run.mjs` before it saves a 3D, 2D or root
picture. When the wait runs, the picture must repeat and the pending counters and global
transforms must stay unchanged for both `RENDER_QUIET_FRAMES` frames and `RENDER_QUIET_MSEC`
milliseconds. If the scene never settles, the harness warns and saves the picture at process
frame `NEVER_SETTLES_CAPTURE_FRAME`, counted from the frame the scene enters. That capture is the
harness frame, which the previewer's `HARNESS_CAPTURE` names.

## Save a Forward+ view

Use stock Godot 4.6.3 with Vulkan and the usual comparison driver. Give each capture an
empty directory outside the source project. A repeated `--capture-node` selects another
Node3D relative to the scene root. Use `.` for the root itself.

```sh
pnpm ref:godot scenes/fixtures/unit-directional-light-3d.tscn --width 320 --height 240 \
  --set 'Marker:position=Vector3(1.25,-0.5,0)' --capture-node Marker --capture-dir /tmp/sun-view
node --input-type=module <<'JS'
import { readCapture } from './scripts/godot-ref/viewCapture.mjs';
import { floatLanes } from './scripts/godot-ref/viewManifest.mjs';
const { manifest, png, scenePath } = await readCapture('/tmp/sun-view');
const marker = manifest.nodes.find(node => node.path === 'Marker');
console.log(floatLanes(marker.global, 12, 'Marker.global').slice(-3));
console.log(manifest.draw.ordinal, manifest.draw.completed, manifest.draw.callbacks);
JS
```

The first line prints `[ 1.25, -0.5, 0 ]`. The next printed `157 157 1` on lavapipe.
The count can vary. The first two numbers must match, and there must be exactly one
root callback in that draw. A passive `POST_TRANSPARENT` effect matches the root render
target. It copies values while the callback owns them. The draw signals bound a single
slot protected by a mutex. The normal image save and the slot read happen after the
same final draw, including any wait for fog jitter. The capture adds no draw.

The directory contains the usual PNG as `reference.png` and a version 1 `manifest.json`.
`readCapture` checks the PNG checksum and size, schema, draw, engine identity and source files.
The fixture root is relative to the checkout. For an external scene supply its location as
`readCapture(dir, { scene })`. The harness hashes all files staged from the source project
before import except the generated `.godot/` cache. This includes shader includes, binary
resources, import settings and files whose dependencies cannot be read from scene text.
Any file addition, edit or removal under that root calls for recapture.

The manifest records the ordered host operations and camera selection under `settings`.
Transform and projection values are little-endian float32 bytes in hexadecimal, preserving
signed zero. Each transform holds the X, Y and Z basis columns followed by the origin in
Godot scene units. Each projection holds the X, Y, Z and W columns. `camera.rawProjection`
comes from Camera3D. `draw.correctedProjection` already includes the renderer's depth
correction and jitter. Use the raw camera values for a camera input. `camera.lens` stores
FOV in degrees, size, near, far, the two frustum offsets and the horizontal and vertical
camera offsets, in order. The viewport, internal resolution and target sizes are in pixels.

Capture supports a static mono root 3D preview. It refuses an existing camera or world
compositor, renderer fallback, a moving or unsettled view and ambiguous callbacks.
Use a separate `--gpu-time` run to measure frame costs on the host GPU.

## Replay a saved Forward+ view

For the capture above, run this from the same checkout or another checkout with
the same project inputs and Godot 4.6.3 installation.

```sh
pnpm ref:replay /tmp/sun-view
```

The command reads the original directory without writing to it. A new Godot process
applies the saved local transforms and the camera's pose and lens before the normal
render wait. It checks the evaluated poses, both projections and the viewport, then
compares every pixel with the saved PNG. If those checks pass, the comparison browser
opens the same scene through the measured camera and applies the selected transforms.

The last line is JSON. To record a successful run, including its decoded RGBA hashes,
keep that line after checking the exit status.

```sh
pnpm -s ref:replay /tmp/sun-view > /tmp/replay.log && tail -n 1 /tmp/replay.log > /tmp/replay.json
node -p 'const r = require("/tmp/replay.json"); [r.godot, r.textScene].map(v => [v.changedPixels, v.mean, v.max, v.over2])'
```

The moved Marker at 320 × 240 on lavapipe gave the following rows.

```text
[ [ 0, 0, 0, 0 ], [ 7666, 0.035659722222222225, 1, 0 ] ]
```

Each row compares one image to the saved Godot PNG. The columns count pixels with
any changed channel, give the mean absolute RGB channel error and maximum RGBA
channel error in steps of 1/255, then count pixels over 2/255. The first row must
be exact. The second row measures TextScene and has the same interpretation as
`pnpm ref:diff`. A difference in that row alone leaves the exit status at zero.

A changed file, corrupt image, incompatible version or unreproducible reference exits
nonzero. For example, a difference at `nodes[0].global` can mean a parent moved.
Capture the parent as well as the child and repeat. Check `camera.rawProjection`
before investigating `draw.correctedProjection`. Only the latter includes the
renderer correction. A fresh draw has its own ordinal and target ID.

The fixture must be available to the web previewer under `scenes/`. The measured
camera includes roll and offsets. A scene camera keeps its authored attributes
and environment. The command never executes the recorded host calls or replays
their text. Changes beyond camera values and selected Node3D transforms, such
as a material edit, need to be present in the original fixture. The still view
cannot reproduce arbitrary game state.

## Editing a settled scene

In `pnpm ref:diff`, `--settle` waits for the preceding scene changes to render on both sides.
Place it first to edit after the initial load, or between writes to let deferred work finish.
Godot can keep an instance uniform's previous default across a material change once the
renderer has assigned its slot. A write during scene construction can miss that state.

```sh
pnpm ref:diff unit-canvas-shader-instance-uniforms.tscn --settle \
  --set Warm:instance_shader_parameters/strength=0.84 --settle \
  --set Warm:instance_shader_parameters/strength=null --keep
```

Each explicit wait starts a fresh frame budget for the next stage. The reference sets up
the final 3D view after the writes. Only the final picture enters the comparison.
Without the flag, adjacent writes still run together. The same ordered operations are
available in a visual scene's `hostCalls` array with `{ settle: true }`.

## What is pending

**Pipeline compilation.** Godot compiles a material's pipeline in the background and draws the
ubershader until it lands (`render_forward_clustered.cpp:509-514`). The ubershader culls with
`gl_FrontFacing` (`scene_forward_clustered.glsl:3010-3016`), which is true for a point, so a
cull-front point is missing from a capture taken too early. Nothing counts the compilations that
finish, only the ones queued (`pipeline_hash_map_rd.h:114-116`,
`rendering_server_default.cpp:307-317`). The wait sums the five queued-compilation counters.

**Texture loading.** `load()` returns a finished resource, so every texture the scene names is read
before the first draw (`resource_loader.cpp:541`). Godot 4.6.3 streams none in afterwards. A texture
made later, such as a viewport's target, moves `RENDERING_INFO_TEXTURE_MEM_USED`
(`renderer_rd/storage_rd/utilities.cpp:303-304`). Godot refreshes that value every frame
(`rendering_server_default.cpp:205`).

**Temporal volumetric fog.** The fog mixes `temporal_reprojection_amount` of a history that starts
black (`volumetric_fog_process.glsl:683`, `fog.cpp:482`). It jitters each frame by `frame % 16`
(`fog.cpp:1113`). A settled fog scene is saved on the frame that samples the last jitter, the
frame the previewer shows. A scene that never settles is saved at the harness frame.

**Screen-space indirect lighting (SSIL).** SSIL samples mip level 5 of the previous frame
(`ssil.glsl:211`). Godot clears the frame history to black when it creates the texture
(`ss_effects.cpp:394`). The lighting shader adds the SSIL result to ambient light
(`scene_forward_clustered.glsl:2165-2175`). Godot copies the internal colour texture into the
frame history for the next draw (`render_forward_clustered.cpp:2414-2417`).

**Moving transforms.** The tree is paused and the time scale is 0, so game logic stops. A
transform notification still runs (`scene_tree.cpp:193-204`), so a RemoteTransform relay cycle
moves its nodes on every frame (`remote_transform_3d.cpp:118-126`). The picture misses that motion
once the nodes leave the view, and the clock would then pick the frame. The wait reads the global
transform of every Node3D and CanvasItem in the viewport, so such a scene runs the whole wait and
the frame it is captured at does not depend on the host.

A Skeleton2D with a modification stack keeps processing through the pause, as the editor runs the
stack on the bones (`skeleton_2d.cpp:630-639`). Children retain the mode they inherited.
A stack that never settles runs the whole wait too. An intermediate `--settle` restores
process mode inheritance before the next host edit.

In an editor view, a VisibleOnScreenEnabler2D or VisibleOnScreenEnabler3D leaves its target
alone (`visible_on_screen_notifier_2d.cpp:211-225`, `visible_on_screen_notifier_3d.cpp:168-182`).
The scratch scene clears the enabler's target path before the nodes enter the tree.
In-game and `--no-previews` keep the target path.

**Picture comparison.** The wait compares consecutive pictures unless volumetric fog uses temporal
reprojection. With that fog history, the wait compares each picture with the one
`FOG_JITTER_CYCLE_FRAMES` frames back.

## Audio under Xvfb

The virtual display draws the scene with Godot's normal renderer. The `godotSpawnPlan` launcher
selects `--audio-driver Dummy` under Xvfb. Without a sound device, trying ALSA first reports an engine
error before Godot selects Dummy (`audio_driver_alsa.cpp:90`, `audio_server.cpp:225-247`).
The dummy driver still mixes audio (`audio_driver_dummy.cpp:54-72`). A GPU recording on a real
host display keeps the host driver. Headless imports already use Dummy.

## The time scale

`pnpm ref:godot`, `pnpm ref:ours` and `pnpm ref:diff` accept `--time <seconds>` for a non-negative shader `TIME`.
The project rollover applies. For example, with the default rollover, `--time 3601` captures the frame at 1 second.

```bash
pnpm ref:diff unit-tile-map-layer-animation.tscn --time 3.2
```

The bootstrap sets `Engine.time_scale` to zero and calls `RenderingServer.force_draw(false, seconds)` before it loads the scene.
This advances the renderer's clock without giving the step to the scene's particles (`rendering_server_default.cpp:69-102`).
The script reads the seconds from their double-precision bytes to keep the exact instant at frame boundaries.
The frame step must also fit the renderer's single-precision field (`render_scene_data_rd.h:88`).
The process rate stays at 1,000 frames per second, so a transform relay cycle reaches the same harness frame.
The empty draw counts towards the fog jitter sequence. It does not increment `Engine.get_frames_drawn()`.
The time scale stays at zero across `--settle` and resizes.
The previewer pins the same instant for the view and its SubViewports.
Use `--particles` separately to advance emitters.
With `--time`, a CPU emitter with `fixed_fps = 0` gets no 1 ms first step (`cpu_particles_2d.cpp:759-760`).
`--gpu-time` and `--no-previews` need a running clock, so neither accepts `--time`.

Without `--time` or `--gpu-time`, a reference picture holds shader `TIME` at zero from the first draw. A paused tree alone
still gives the renderer a frame step (`main.cpp:4837-4841,4990-4994`). The bootstrap sets
`rendering/limits/time/time_rollover_secs` to `1e-50` before loading the scene. The renderer
takes the remainder in double precision (`renderer_compositor_rd.cpp:108-117`). The divisor
is positive and every remainder rounds to zero in a shader's float uniform. The scratch project
omits the project's feature overrides for this setting. The frame delta, particle requests and
fog jitter frame count keep their values.

`ref:ours` holds the scene request until `textscene.pinShaderTime(seconds)` has set the clock in the view and its render worker.
This gives a SubViewport with `UPDATE_ONCE` the requested time on its only draw.
It also keeps a live particle step from changing the opening pose In-game.
Effect stages pin the clock only with `--time`. A visual golden pins it at its `shaderTime`.
Animated captures keep their own clock settings.

The render wait sets `Engine.time_scale` to zero to hold movers. A 2D particle request holds it
from before the first draw so a CPU emitter sees a zero delta. A Godot `--gpu-time` run keeps the
project's rollover, holds the preview clock before loading the scene, and restores the scale
from before the first hold after it saves the picture. With `--gpu-time --no-previews`,
the scene runs through convergence before the render wait. Its opening picture can already
show elapsed time.
`ref:ours --gpu-time` leaves the clock unpinned and switches on Play shaders after the opening image.
Both engines then advance shader time and particles during recording, including sky
radiance updates (`sky.cpp:1031`). For preview timings Godot resumes pausable emitters
while the tree stays paused. The harness follows inherited process modes, leaves disabled
emitters off and preserves the mode of emitters that run only while paused. Freezing a
soft body or running a skeleton stack keeps each child's inherited mode. Resuming an
emitter keeps its pausable children paused unless they are emitters too. Use
`--particles settle` on the Godot side to start at the preview pose.
Godot keeps its fixed 1 ms frame step. The previewer uses its own frame deltas, so a
recording measures playback work and does not synchronise poses by frame number.
`perf:compare` checks `recording.playShaders` to keep playing and held runs separate.

The harness always runs the wait in preview mode and in `--mode in-game`. With `--no-previews`,
it runs the wait only when the active `Environment` enables SSIL or volumetric fog with temporal
reprojection. Other scenes keep their runtime time scale.

## Particle order in software

For software references of scenes that can link sub-emitters, the harness gives lavapipe
[one worker](https://docs.mesa3d.org/envvars.html#envvar-LP_NUM_THREADS) with
`LP_NUM_THREADS=1`. A sub-emitter has 64 particles per workgroup. Each inactive
slot tries to claim an emission with `atomicAdd` (`particles.glsl:7,342-347`).
Two groups can claim them in different orders across runs, even with a single
emission, a fixed seed and a stopped clock. A shader that reads `INDEX` can
then choose a different velocity. Waiting longer repeats the resulting picture.

The single worker gives the preview's index order a reproducible comparison.
Hardware can schedule the groups in a different order.

After import, a headless Godot pass can follow the selected scene's dependencies
with `ResourceLoader.get_dependencies`. It uses the imported UID map, including
the fallback paths of missing UIDs. The pass starts only the harness scene.
It does not walk unrelated scenes or the editor's import cache.

The check includes nested scenes, imported scenes, scripts that can create
links, loaded native extensions, opaque resources, runtime autoloads and
host edits that can attach scripts, load resources or call methods. It can
select one worker even if the scene never emits a particle. Examples include
an imported model stored as a packed scene, a binary resource and an inherited
script.

Godot 4.6.3 returns no dependencies from the GDScript parser
(`gdscript_parser.h:1634–1637`). The probe treats constructors, loads, script
parents, references to other registered classes and access to `RenderingServer`,
`ResourceLoader` or `GDScript` as possible sources of links. It counts these
identifiers in comments and strings too, since a string can name a method.
Other scenes keep the normal worker count so heavy captures can finish within
the engine timeout.

The report's `renderer.lpNumThreads` holds the setting that Godot received, or
`null` when the driver selects the count. Imports, shader probes, browser
captures and host GPU timings keep their own settings.

## The quiet window

Godot signals no end of a pipeline compilation, which runs on a worker thread. The window must
outlast it, so it holds for `RENDER_QUIET_FRAMES` frames and `RENDER_QUIET_MSEC` milliseconds.

The `point-cull-front` calibration scene queues thirteen pipelines, and the old fixed wait loses its
cull-front point. A window of 30 frames passed on a quiet machine and failed on all four of four runs
at once. A window of 150 frames passed on all four. The milliseconds cover a scene whose frames are
quick, so that 150 of them end before the compile does.

## The import pass

Before the render pass, `renderInto` runs `godot --headless --import` so every texture, font and
mesh exists as a `.godot/imported` artefact. An import that times out is fatal: the render would
draw the scene without the assets the import did not reach, and save that picture as the reference.
The harness retries once in a clean copy of the project, then throws, and `pnpm ref:diff` lists the
scene as unmeasured. A non-zero exit that is not a timeout stays non-fatal, because a project with
nothing to import is an ordinary case.

Godot 4.6.3 imports fonts on worker threads, and about one whole-tree import in five deadlocks
there: a 0-byte `.fontdata` temporary stays behind and every thread waits on a futex. The generated
`project.godot` sets `editor/import/use_multiple_threads=false`, which measured 0 hangs in 20
imports of `scenes/fixtures`, against 5 hangs in 15 with threads. A good import takes 6 to 10 s.

## Concurrent preview captures

Preview harnesses share a lock per local working copy. `HARNESS_LOCK_WAIT_MS` sets the wait limit (default 20 minutes, 0 fails immediately). Plain `pnpm build` and `pnpm dev` run outside the lock.
