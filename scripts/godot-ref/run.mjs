#!/usr/bin/env node
/**
 * Renders a `.tscn` through the real Godot engine, so a parity question is answered by
 * measurement. It needs a local Godot 4.6 (`godot`), `xvfb-run` and a Vulkan driver (lavapipe,
 * `mesa-vulkan-drivers`, on a host without a GPU), which CI does not have, so it is a developer
 * tool, not a gate. Without Vulkan, Godot falls back to the Compatibility renderer, and the tool
 * refuses that render. Each flag's reason stands beside its case in `parseArgs`.
 *
 * @example
 *   pnpm ref:godot scenes/fixtures/unit-plane-mesh.tscn --out /tmp/ref.png
 *   pnpm ref:godot scripts/godot-ref/scenes/preview-lighting.tscn \
 *     --camera 0,1.5,4 --look-at 0,0.8,0 --probe 200,8 --probe 200,292
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { PNG } from 'pngjs';
import {
  CANVAS_2D_CANVAS,
  CANVAS_2D_CAPTURE,
  CANVAS_CAPTURE,
  SETTLE_SIM_SECONDS,
} from '../visual/previewServer.mjs';
import { canvas2DCanvasFor } from '../visual/preview/appContract.mjs';
import { LAVAPIPE_LOADER_ENV } from './lavapipe.mjs';
import { xvfbSupportsAutoDisplay } from './engineTools.mjs';
import {
  formatGpuTime,
  GPU_TIME_DEFAULT_FRAMES,
  GPU_TIME_WARMUP_FRAMES,
  GPU_TIME_ARGV,
  gpuTimeScript,
  hasHostDisplay,
  parseGpuTime,
} from './gpuTime.mjs';
import { resolveProjectRoot } from './projectRoot.mjs';
import { needsOrderedEmissions, stageParticleProbe } from './particleOrder.mjs';
import { frameSettings, gameWrites, projectWrites, withoutSettings } from './projectSettings.mjs';
import { canStepShaderTime } from './shaderTime.mjs';
import { prepareCapture, validateCaptureOptions } from './viewCapture.mjs';
import { VIEW_PROBE } from './viewProbe.mjs';
import { restoreScript } from './viewRestore.mjs';

/**
 * The frame `capture-ours.mjs` produces, so a probe coordinate addresses the same surface point
 * in both harnesses. At a shared vertical fov a wider frame covers a wider horizontal frustum, so
 * no rescaling maps probes 1:1 across two aspect ratios.
 */
const DEFAULT_WIDTH = CANVAS_CAPTURE.width;
const DEFAULT_HEIGHT = CANVAS_CAPTURE.height;

/** `editors/3d/default_fov`. A `Camera3D` node's own default is 75. */
export const EDITOR_FOV = 70;

/**
 * Godot's `--fixed-fps`: a constant process delta and no `add_frame_delay`
 * (`main/main.cpp:1902,4830,5071`). It changes only what Godot believes elapsed, never how many
 * frames run or what is drawn. 1 ms floors a `1/fixed_fps` step to zero for any emitter below
 * four-figure rates, and is negligible unquantised: a higher value gains nothing.
 */
export const REFERENCE_FIXED_FPS = 1000;

/** `VolumetricFog::MAX_TEMPORAL_FRAMES` (`servers/rendering/renderer_rd/environment/fog.h:303`). */
export const FOG_JITTER_CYCLE_FRAMES = 16;

/**
 * Jitter cycles the bootstrap draws while volumetric fog's temporal history converges. At the
 * largest `temporal_reprojection_amount`, 0.99 (`scene/resources/environment.cpp:1548`), the
 * history needs about 620 frames to come within half a step of 255.
 */
export const FOG_HISTORY_MAX_CYCLES = 48;

/**
 * Frames, and milliseconds, the render wait needs the picture, the compilations queued and the
 * texture memory to hold still. A pipeline compiles on a worker thread that signals no end, so the
 * window must outlast the compile. `render-wait.md` gives the measure behind both numbers.
 */
export const RENDER_QUIET_FRAMES = 150;
export const RENDER_QUIET_MSEC = 2000;

/** Process frames before the render wait, in which an import lands and shaped text measures. */
export const CONVERGENCE_FRAMES = 6;

/** The longest fog convergence, then the quiet window: the frames the render wait allows. */
export const RENDER_WAIT_MAX_FRAMES = FOG_HISTORY_MAX_CYCLES * FOG_JITTER_CYCLE_FRAMES + RENDER_QUIET_FRAMES;

/**
 * The process frame the render wait ends at when the scene never settles. It counts from the frame
 * the scene enters, so a reflection probe's frames shorten the wait, not move the capture. The
 * previewer's `HARNESS_CAPTURE` draws a relay cycle at this frame.
 */
export const NEVER_SETTLES_CAPTURE_FRAME = CONVERGENCE_FRAMES + RENDER_WAIT_MAX_FRAMES - 1;

/**
 * `--quit-after`: a backstop for a bootstrap that never quits. It sits above the render wait's
 * frames plus the six convergence frames and the reflection probe frames before it.
 */
const RENDER_QUIT_AFTER_FRAMES = 1200;

/**
 * Default seconds `--particles` advances: zero. Unlike the preview sun, a particle instant has no
 * value Godot defines: the editor runs the emitter on wall clock (`cpu_particles_2d.cpp:1262`
 * has no `is_editor_hint` guard). A derived default would write our convention into the
 * reference, and a non-zero one would move every reference image this harness has made.
 */
export const PARTICLES_PROCESS_DEFAULT = 0;

/**
 * `Node3DEditorViewport::Cursor()`: where the editor opens every scene (distance 4, fov 70), and
 * where the previewer opens it through `godotEditorCamera.ts`. So a bare `ref:godot` and a bare
 * `ref:ours` frame the same picture. Plain node cannot import that TypeScript, so `run.test.mjs`
 * asserts these against it: a one-sided edit would make every later probe wrong.
 */
export const EDITOR_CAMERA_DIRECTION = [0.4207355, 0.4794255, 0.7701512];
export const EDITOR_CAMERA_DISTANCE = 4;

/** `frameSceneBounds.ts`'s margin, for the opt-in framed mode. */
export const FRAME_MARGIN = 1.6;

/** The `--mode` values. The root-window arms come last, so a rejection keeps its `auto|2d|3d|…` prefix. */
export const RENDER_MODES = ['auto', '2d', '3d', '2d-root', 'in-game'];

/** The scene as the root window's own scene with no script run, as the game starts it. */
export const IN_GAME_MODE = 'in-game';

/** Each flag `in-game` would ignore, why, and how a `renderReference` option sets it. */
const IN_GAME_IGNORED = [
  ['--scene-camera', 'the game looks through the camera the scene makes current', (o) => o.sceneCamera],
  ['--no-previews', 'the mode never adds the editor preview lighting', (o) => o.previews === false],
  ['--camera', 'the mode adds no camera', (o) => o.camera != null],
  ['--look-at', 'the mode adds no camera', (o) => o.lookAt != null],
  ['--frame', 'the mode adds no camera', (o) => o.frame],
  ['--fov', 'the mode adds no camera', (o) => o.fovExplicit],
  ['--emit-bounds', 'the mode places no camera from bounds', (o) => o.boundsOut != null],
  ['--width', 'the window is the size the project sets', (o) => o.width !== null],
  ['--height', 'the window is the size the project sets', (o) => o.height !== null],
  ['--gpu-time', 'the bootstrap times only its own captures, not the game', (o) => o.gpuTimeFrames > 0],
];

/**
 * Driver to the rendering method that offers it (main.cpp:2547-2565). A one-step gap on a
 * channel whose value x 255 is fractional moves with the driver, so it is not a parity defect.
 * Linux builds ship vulkan and the GLES3 trio. `d3d12` and `metal` stay because the table is the
 * engine's, and the engine rejects them itself.
 */
export const DRIVER_NAMES = ['vulkan', 'd3d12', 'metal', 'opengl3', 'opengl3_angle', 'opengl3_es'];

export const RENDERING_DRIVERS = {
  vulkan: 'forward_plus',
  d3d12: 'forward_plus',
  metal: 'forward_plus',
  opengl3: 'gl_compatibility',
  opengl3_angle: 'gl_compatibility',
  opengl3_es: 'gl_compatibility',
};

/** The method of `--rendering-driver`, else of the source project. */
export function requestedRenderingMethod(projectMethod, renderingDriver) {
  return renderingDriver ? RENDERING_DRIVERS[renderingDriver] : projectMethod;
}

/**
 * The refusal for a render drawn by another method than the one asked for, or null. Godot falls
 * back to OpenGL 3 when Vulkan does not start (its log names `display_server_x11.cpp:7046`), and
 * the Compatibility renderer answers parity questions differently: two equal suns, one shadowed,
 * light a grey ground to 186 there and to 129 under Forward+. Null `rendered` means the bootstrap
 * wrote no report, so there is nothing to compare.
 */
export function renderingMethodFallbackMessage(requested, rendered) {
  if (!rendered || rendered.method === requested) return null;
  return (
    `Refusing to answer: this reference asks for ${requested}, but Godot rendered with ` +
    `${rendered.method} (${rendered.driver}), so it fell back. Install a driver for the asked ` +
    'method (lavapipe, `mesa-vulkan-drivers`, for vulkan), or pass --rendering-driver to measure ' +
    'the other method on purpose.'
  );
}

/** The refusal for a Vulkan frame off lavapipe, or null. OpenGL (Xvfb software) frames pass. */
export function renderingDeviceMessage(rendered) {
  if (!rendered || rendered.driver !== 'vulkan' || /llvmpipe/i.test(rendered.adapter)) return null;
  return (
    `Refusing to answer: Godot rendered on "${rendered.adapter}", not on lavapipe, the driver the ` +
    'comparison browser renders on. Install mesa-vulkan-drivers, which provides lavapipe.'
  );
}

/**
 * Draws the project-viewport rectangle as the root window, for the settings Godot hands only to
 * the root (`ROOT_ONLY_VIEWPORT_PROPERTIES`). The SubViewport arm stays the default: no window
 * manager or screen size reaches its rectangle, and it refuses when a project sets one of those.
 */
export const ROOT_WINDOW_MODE = '2d-root';

/**
 * What `renderAs` gives for `mode`, or for the root window where a project setting cannot reach that mode.
 * @canonical render a scene in the mode that answers for its project's viewport settings
 */
export async function renderWhereSettingsReach(renderAs, mode = 'auto') {
  try {
    return await renderAs(mode);
  } catch (error) {
    if (!error?.rootOnlyDrift) throw error;
    return renderAs(ROOT_WINDOW_MODE);
  }
}

/**
 * The 2D viewport settings Godot applies to `SceneTree`'s root `Window` and to nothing else, so a
 * `SubViewport` keeps the class default (`defaultAt`). `main/main.cpp`'s game-only block
 * (`if (!editor && !project_manager)`, main/main.cpp:4521, through `sml->get_root()`) and the
 * `SceneTree` constructor write only to `root`, and `Viewport` has no inheritance path for these.
 */
export const ROOT_ONLY_VIEWPORT_PROPERTIES = [
  // `property` is the script-side name from `scene/main/viewport.cpp`'s `ADD_PROPERTY` block,
  // not the setter's (`oversampling` for `set_use_oversampling`, `transparent_bg` for
  // `set_transparent_background`). A name Godot does not expose reads null on both viewports and
  // compares equal, so the bootstrap proves each name exists before it compares.
  {
    property: 'gui_snap_controls_to_pixels',
    setting: 'gui/common/snap_controls_to_pixels',
    appliedAt: 'main/main.cpp:4577-4578',
    defaultAt: 'scene/main/viewport.h:267',
  },
  {
    property: 'oversampling',
    setting: 'gui/fonts/dynamic_fonts/use_oversampling',
    appliedAt: 'main/main.cpp:4583-4584',
    defaultAt: 'scene/main/viewport.h:244',
  },
  {
    property: 'canvas_item_default_texture_filter',
    setting: 'rendering/textures/canvas_textures/default_texture_filter',
    appliedAt: 'main/main.cpp:4586-4589',
    defaultAt: 'scene/main/viewport.h:419',
  },
  {
    property: 'canvas_item_default_texture_repeat',
    setting: 'rendering/textures/canvas_textures/default_texture_repeat',
    appliedAt: 'main/main.cpp:4587-4591',
    defaultAt: 'scene/main/viewport.h:420',
  },
  {
    property: 'snap_2d_transforms_to_pixel',
    setting: 'rendering/2d/snap/snap_2d_transforms_to_pixel',
    appliedAt: 'scene/main/scene_tree.cpp:2106-2107',
    defaultAt: 'scene/main/viewport.h:268',
  },
  {
    property: 'snap_2d_vertices_to_pixel',
    setting: 'rendering/2d/snap/snap_2d_vertices_to_pixel',
    appliedAt: 'scene/main/scene_tree.cpp:2109-2110',
    defaultAt: 'scene/main/viewport.h:269',
  },
  {
    property: 'msaa_2d',
    setting: 'rendering/anti_aliasing/quality/msaa_2d',
    appliedAt: 'scene/main/scene_tree.cpp:2079-2080',
    defaultAt: 'scene/main/viewport.h:309',
  },
  {
    property: 'transparent_bg',
    setting: 'rendering/viewport/transparent_background',
    appliedAt: 'scene/main/scene_tree.cpp:2085-2086',
    defaultAt: 'scene/main/viewport.h:264',
  },
  {
    property: 'use_hdr_2d',
    setting: 'rendering/viewport/hdr_2d',
    appliedAt: 'scene/main/scene_tree.cpp:2088-2089',
    defaultAt: 'scene/main/viewport.h:265',
  },
  {
    property: 'sdf_oversize',
    setting: 'rendering/2d/sdf/oversize',
    appliedAt: 'scene/main/scene_tree.cpp:2145-2146',
    defaultAt: 'scene/main/viewport.h:331',
  },
  {
    property: 'sdf_scale',
    setting: 'rendering/2d/sdf/scale',
    appliedAt: 'scene/main/scene_tree.cpp:2147-2148',
    defaultAt: 'scene/main/viewport.h:332',
  },
  // No 3D entries (`msaa_3d`, TAA, debanding, occlusion culling, mesh LOD, the shadow atlas,
  // VRS): the 3D path renders into the root window's own viewport and observes them.
];

/**
 * The message the harness throws instead of the SubViewport's answer, which would be the class
 * default: a confident wrong number. No flag silences it, since `--mode 2d-root` answers the
 * question. `null` when there is nothing to report.
 */
export function rootOnlyDriftMessage(report) {
  if (!report) return null;
  const drift = report.drift ?? [];
  const missing = report.missing ?? [];
  if (drift.length === 0 && missing.length === 0) return null;

  const cite = (property) => ROOT_ONLY_VIEWPORT_PROPERTIES.find((e) => e.property === property);
  const named = drift.map(({ property }) => cite(property)?.setting ?? property);

  // The first line carries the settings and the remedy, because the batch capture tools log
  // `error.message.split('\n')[0]` and nothing else.
  const lines = [
    named.length > 0
      ? `Refusing to answer: this 2D capture nests the scene in a SubViewport, so ` +
        `${named.join(', ')} cannot reach it — re-run with --mode 2d-root, which draws the ` +
        'same rectangle AS the root window.'
      : 'Refusing to answer: this 2D capture could not check the root-window-only viewport ' +
        `settings at all — ${missing.join(', ')} are not exposed under those names.`,
  ];

  for (const { property, root, nested } of drift) {
    const entry = cite(property);
    lines.push(
      `  ${entry?.setting ?? property} — root window ${root}, this capture ${nested} ` +
        `(Viewport.${property}; applied at ${entry?.appliedAt ?? '?'}, and a Viewport keeps ` +
        `its class default at ${entry?.defaultAt ?? '?'})`
    );
  }

  if (missing.length > 0) {
    lines.push(
      'The engine does not expose these under the names this harness asked for, so nothing ' +
        `was compared for them: ${missing.join(', ')}. Re-derive them from the ADD_PROPERTY ` +
        'block in scene/main/viewport.cpp.'
    );
  }

  return lines.join('\n');
}

/** Godot's preview sun: white, energy 1.0, shadows on, euler (-60°, 150°, 0). */
const PREVIEW_SUN_ALTITUDE_DEG = -60;
const PREVIEW_SUN_AZIMUTH_DEG = 150;

/** `_load_default_preview_settings`'s sky and ground colours. */
const PREVIEW_SKY_TOP = [0.385, 0.454, 0.55];
const PREVIEW_GROUND_BOTTOM = [0.2, 0.169, 0.133];

/**
 * Rejects NaN early. As `viewport_width=NaN` Godot produces nothing and never exits, so both
 * 300 s spawn timeouts elapse before an unrelated "produced no image".
 */
function positiveNumber(flag, raw) {
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`${flag} needs a positive number, got "${raw}"`);
  }
  return value;
}

/** The frames of the `--gpu-time` at `argv[index]`: the count that follows it, or the default. */
export function gpuTimeFramesAt(argv, index) {
  if (!/^[\d.]+$/.test(argv[index + 1] ?? '')) return { frames: GPU_TIME_DEFAULT_FRAMES, index };
  return { frames: positiveInteger('--gpu-time', argv[index + 1]), index: index + 1 };
}

function positiveInteger(flag, raw) {
  const value = positiveNumber(flag, raw);
  if (!Number.isInteger(value)) throw new Error(`${flag} needs a whole number, got "${raw}"`);
  return value;
}

/** `--particles settle`: each emitter at the instant the previewer draws it. */
export const PARTICLES_SETTLE = 'settle';

/** `--particles`: seconds to advance every emitter, or {@link PARTICLES_SETTLE}. */
export function particlesArg(raw) {
  return raw === PARTICLES_SETTLE ? PARTICLES_SETTLE : nonNegativeNumber('--particles', raw);
}

/** Like `positiveNumber`, but 0 is a meaningful value rather than a mistake. */
export function nonNegativeNumber(flag, raw) {
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0 || String(raw).trim() === '') {
    throw new Error(`${flag} needs a non-negative number, got "${raw}"`);
  }
  return value;
}

export function validateShaderTime({ shaderTime, gpuTimeFrames, particles, previews }, hasParticles = false) {
  if (shaderTime === undefined) return;
  if (!canStepShaderTime(shaderTime))
    throw new Error(
      `--time needs a non-negative step that fits a finite single-precision float, got ${shaderTime}`
    );
  if (previews === false)
    throw new Error('--time cannot take --no-previews: the runtime needs a running clock');
  if (hasParticles || particles)
    throw new Error('--time cannot take --particles: capture each pose separately');
  if (gpuTimeFrames) throw new Error('--time cannot take --gpu-time: GPU timing needs a running clock');
}

function vec2(flag, raw) {
  const parts = String(raw)
    .split(',')
    .map((n) => Number(n.trim()));
  if (parts.length !== 2 || parts.some((n) => !Number.isInteger(n))) {
    throw new Error(`${flag} needs two comma-separated integers, got "${raw}"`);
  }
  return parts;
}

/** Enum-flag validation, shared so a new flag does not invent a fourth wording. */
export function oneOf(flag, allowed, raw) {
  const value = String(raw).toLowerCase();
  if (!allowed.includes(value)) {
    throw new Error(`${flag} takes one of ${allowed.join('|')}, got "${value}"`);
  }
  return value;
}

export function vec3(flag, raw) {
  const parts = String(raw)
    .split(',')
    .map((n) => Number(n.trim()));
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
    throw new Error(`${flag} needs three comma-separated numbers, got "${raw}"`);
  }
  return parts;
}

/** One destination for the measurement, separate from the scene and image it describes. */
export function reportPath(previous, next, flag = '--report') {
  if (previous || !next || next.startsWith('--')) throw new Error(`${flag} needs one output path`);
  return next;
}

export function parseArgs(argv) {
  const args = {
    scene: null,
    out: null,
    report: null,
    width: null,
    height: null,
    previews: true,
    // The editor viewport's fov, not a bare Camera3D's 75: the previewer draws at 70, so 75 would
    // be a silent zoom difference in every frame.
    fov: EDITOR_FOV,
    fovExplicit: false,
    emitBounds: false,
    frame: false,
    sceneCamera: false,
    sceneCameraPath: null,
    // 2D or 3D belongs to the scene, so the engine decides (`_is_canvas_scene`). A JS copy of
    // Godot's class hierarchy would be one more pair to keep in step, and no picture shows drift.
    mode: 'auto',
    camera: null,
    lookAt: null,
    probes: [],
    patch: 1,
    // One number for every emitter, while the previewer's window is one `lifetime` per emitter.
    // Arbitrate a scene whose emitters differ on a fixture that holds one instant instead.
    particles: PARTICLES_PROCESS_DEFAULT,
    // Null lets the engine pick, so the default reference is not pinned to one rasteriser.
    renderingDriver: null,
    debugCollisions: false,
    hostCalls: [],
    gpuTimeFrames: 0,
  };

  const given = new Set();
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    given.add(arg);
    switch (arg) {
      case '--out':
        args.out = argv[++i];
        break;
      case '--report':
        args.report = reportPath(args.report, argv[++i]);
        break;
      case '--capture-dir':
        args.captureDir = reportPath(args.captureDir, argv[++i], arg);
        break;
      case '--capture-node': {
        const path = argv[++i];
        if (!path || path.startsWith('--')) throw new Error('--capture-node needs a Node3D path');
        (args.captureNodes ??= []).push(path);
        break;
      }
      case '--width':
        args.width = positiveNumber('--width', argv[++i]);
        break;
      case '--height':
        args.height = positiveNumber('--height', argv[++i]);
        break;
      case '--no-previews':
        // `godot --path` runs the game, where the editor's preview sun and environment
        // (`Node3DEditor` members) do not exist and an unlit scene renders black. By default the
        // bootstrap re-implements `Node3DEditor::_node_added`'s yield rule (two presence checks by
        // node type, ignoring `visible`). This flag renders runtime semantics instead.
        args.previews = false;
        break;
      case '--emit-bounds':
        args.emitBounds = true;
        break;
      case '--frame':
        // Fits the geometry bounds as `frameSceneBounds.ts` does (the previewer's opt-in "frame
        // on open"), for a scene too large to read at distance 4.
        args.frame = true;
        break;
      case '--scene-camera':
        // By default a scene's own `Camera3D` is ignored, as in the previewer: the editor keeps
        // its own free camera and draws the node as a frustum gizmo.
        args.sceneCamera = true;
        // An optional node path, since the first of several Camera3Ds in tree order is not a
        // choice anyone made. A named camera proves both harnesses look through the same one.
        if (argv[i + 1] && !String(argv[i + 1]).startsWith('--')) {
          args.sceneCameraPath = argv[++i];
        }
        break;
      case '--mode':
        // Forces the path when the root's type does not settle it: a 3D camera lays Controls out wrongly.
        args.mode = oneOf('--mode', RENDER_MODES, argv[++i]);
        break;
      case '--fov':
        args.fov = positiveNumber('--fov', argv[++i]);
        args.fovExplicit = true;
        break;
      case '--camera':
        // `--camera` and `--look-at` override every other camera choice.
        args.camera = vec3('--camera', argv[++i]);
        break;
      case '--look-at':
        args.lookAt = vec3('--look-at', argv[++i]);
        break;
      case '--probe':
        // Prints the exact RGB at that pixel, which turns "close to Godot" into a number.
        args.probes.push(vec2('--probe', argv[++i]));
        break;
      case '--patch':
        args.patch = positiveNumber('--patch', argv[++i]);
        break;
      case '--time':
        args.shaderTime = nonNegativeNumber('--time', argv[++i]);
        break;
      case '--particles':
        // The editor animates particles, so a paused reference draws a pose the editor never
        // shows. Godot runs the named seconds through `_advance_particles`, on top of an authored
        // `preprocess` (`cpu_particles_2d.cpp:727-731`): `2` on `preprocess = 1.5` settles at 3.5 s.
        // Record the value in the fixture header and the sheet.
        args.particles = particlesArg(argv[++i]);
        break;
      case '--debug-collisions':
        // The editor's "Visible Collision Shapes" run flag: a 2D joint draws its marker in a game too
        // (`pin_joint_2d.cpp:42-50`).
        args.debugCollisions = true;
        break;
      case '--gpu-time':
        // Godot's side of `textscene.profile()`, on the host GPU.
        ({ frames: args.gpuTimeFrames, index: i } = gpuTimeFramesAt(argv, i));
        break;
      case '--rendering-driver':
        args.renderingDriver = oneOf('--rendering-driver', DRIVER_NAMES, argv[++i]);
        break;
      case '--settle':
        args.hostCalls.push({ settle: true });
        break;
      case '--set':
        // A host's write through the scene: the same `set` before the capture.
        args.hostCalls.push(parseSet(argv[++i]));
        break;
      case '--call':
        // A host's call through the scene: the same `call`, in order with each --set.
        args.hostCalls.push(parseCall(argv[++i]));
        break;
      default:
        if (arg.startsWith('--')) throw new Error(`Unknown flag ${arg}`);
        args.scene = arg;
    }
  }
  validateShaderTime(args, given.has('--particles'));
  if (args.mode === IN_GAME_MODE) refuseIgnoredByInGame(given);
  validateCaptureOptions(args);
  if (args.gpuTimeFrames > 0) refuseUntimed(args);
  if (args.scene && args.report) {
    const out = args.out ?? defaultOutPath(args);
    const targets = [args.scene, out];
    if (args.emitBounds) targets.push(out.replace(/\.png$/, '.bounds.json'));
    if (targets.some((path) => resolve(path) === resolve(args.report)))
      throw new Error('--report must be separate from the scene, image and bounds');
  }

  return args;
}

/** One `--set <path>:<property>=<variant text>`. The value is the text after the first `=`. */
export function parseSet(text) {
  const equals = String(text ?? '').indexOf('=');
  const target = equals < 0 ? '' : text.slice(0, equals);
  const colon = target.lastIndexOf(':');
  if (colon <= 0 || colon === target.length - 1) {
    throw new Error(`--set expects <path>:<property>=<variant text>, got "${text}"`);
  }
  return { path: target.slice(0, colon), property: target.slice(colon + 1), text: text.slice(equals + 1) };
}

/** The text between the arguments of one `--call`, since a Variant text holds commas. */
const CALL_ARGUMENT_SEPARATOR = ';';

/** One `--call <path>:<method>[=<variant text>;<variant text>...]`. */
export function parseCall(text) {
  const source = String(text ?? '');
  const equals = source.indexOf('=');
  const target = equals < 0 ? source : source.slice(0, equals);
  const colon = target.lastIndexOf(':');
  if (colon <= 0 || colon === target.length - 1) {
    throw new Error(`--call expects <path>:<method>[=<variant text>;...], got "${text}"`);
  }
  const args = equals < 0 ? [] : source.slice(equals + 1).split(CALL_ARGUMENT_SEPARATOR);
  if (args.some((arg) => arg.trim() === '')) {
    throw new Error(`--call expects a Variant text for each argument, got an empty argument in "${text}"`);
  }
  return { path: target.slice(0, colon), method: target.slice(colon + 1), args };
}

/** Throws for the first flag of `given` that `in-game` would ignore, so no measurement is silently wrong. */
function refuseIgnoredByInGame(given) {
  for (const [flag, reason] of IN_GAME_IGNORED) {
    if (given.has(flag)) throw new Error(`--mode ${IN_GAME_MODE} cannot take ${flag}: ${reason}.`);
  }
}

/** Throws for an OpenGL driver, which records no time, and for a probe of the host-GPU picture. */
function refuseUntimed({ probes, renderingDriver }) {
  if (RENDERING_DRIVERS[renderingDriver] === 'gl_compatibility') {
    throw new Error(
      `--gpu-time cannot take --rendering-driver ${renderingDriver}: it has no RenderingDevice to time.`
    );
  }
  if (probes.length > 0) {
    throw new Error('--gpu-time cannot take --probe: the picture comes from the host GPU, not lavapipe.');
  }
}

/** The size the project asks for. The root-window arm and a timed run pin the window to it. */
export function projectSize({ rootWindow, inGame, onHostGpu, width, height, canvas2DSize }) {
  if (rootWindow) return { ...canvas2DSize, pinWindowToViewport: true };
  if (inGame) return { ...canvas2DSize, inGame: true };
  return { width, height, pinWindowToViewport: onHostGpu, unstretched: onHostGpu };
}

const WINDOW_MODE_SETTING = 'display/window/size/mode';
const TIME_ROLLOVER_SETTING = 'rendering/limits/time/time_rollover_secs';

/** The generated `project.godot`. `inGame` keeps the default environment and the window settings. */
export function projectConfig(
  writes,
  {
    width,
    height,
    pinWindowToViewport = false,
    unstretched = false,
    runScripts = true,
    inGame = false,
    pinShaderTime = false,
  }
) {
  const pinned = {
    config_version: 5,
    'application/run/main_scene': '"res://__ref_main.tscn"',
    // Godot loads override.cfg over this file, so the settings of a game's one arrive in `writes`.
    'application/config/disable_project_settings_override': true,
    'display/window/size/viewport_width': width,
    'display/window/size/viewport_height': height,
    // Godot 4.6.3 deadlocks in 5 of 15 imports of `scenes/fixtures` on threads, and in 0 of 20 on one.
    'editor/import/use_multiple_threads': false,
  };
  const dropped = new Set([
    ...Object.keys(pinned),
    // It draws only on a change, so a settled scene never ends the bootstrap's `frame_post_draw` await.
    'application/run/low_processor_mode',
  ]);

  // The previewer has no default-environment channel, so keeping one biases a comparison. The game has it.
  if (!inGame) dropped.add('rendering/environment/defaults/default_environment');

  // A feature override would take precedence over the bootstrap's clock.
  if (pinShaderTime) dropped.add(TIME_ROLLOVER_SETTING);

  // The monitor a fullscreen or maximised window fills is unknown here, so only the sizes stay.
  if (inGame) dropped.add(WINDOW_MODE_SETTING);

  // An override or a fullscreen mode rescales the frame. A drop for every arm would move every 3D reference.
  if (pinWindowToViewport) {
    dropped.add('display/window/size/window_width_override');
    dropped.add('display/window/size/window_height_override');
    dropped.add(WINDOW_MODE_SETTING);
  }

  const droppedFolders = [];
  // A `viewport` stretch with a scale draws the 3D below the window size: 160 x 120 for 320 x 240 at 2.
  if (unstretched) droppedFolders.push('display/window/stretch/');
  // An autoload that sets the root theme themes every widget.
  if (!runScripts) droppedFolders.push('autoload/', 'autoload_prepend/'); // main.cpp:4397

  const kept = withoutSettings(
    writes,
    (name) => dropped.has(name) || droppedFolders.some((folder) => name.startsWith(folder))
  );
  const pins = Object.entries(pinned).map(([name, value]) => `${name}=${value}`);
  return [...pins, kept, ''].join('\n');
}

/**
 * The per-channel median of a `patch`-sided square (odd, default 1) at each probe. Two rasterisers
 * can cover an edge pixel differently, so a probe near an edge reads a colour from one side only.
 * The median, not the mean, discards such a stray outlier.
 */
export function probePixels(buffer, probes, { patch = 1 } = {}) {
  const png = PNG.sync.read(buffer);
  if (!Number.isInteger(patch) || patch < 1 || patch % 2 === 0) {
    // Non-integer (or NaN, from a bad `--patch`) would set a fractional `reach`
    // and read the buffer at mid-pixel byte offsets, returning garbage.
    throw new Error(`patch must be a positive odd integer, got ${patch}`);
  }
  const reach = (patch - 1) / 2;
  return probes.map(([x, y]) => {
    if (!Number.isInteger(x) || !Number.isInteger(y)) {
      // A fractional coordinate lands the byte index mid-pixel, so the
      // "colour" returned is the tail of one pixel and the head of the next.
      throw new Error(`probe ${x},${y} must be integer pixel coordinates`);
    }
    if (x - reach < 0 || y - reach < 0 || x + reach >= png.width || y + reach >= png.height) {
      throw new Error(`probe ${x},${y} (patch ${patch}) falls outside the ${png.width}x${png.height} image`);
    }
    const channels = [[], [], []];
    for (let dy = -reach; dy <= reach; dy++) {
      for (let dx = -reach; dx <= reach; dx++) {
        const i = (png.width * (y + dy) + (x + dx)) * 4;
        for (let c = 0; c < 3; c++) channels[c].push(png.data[i + c]);
      }
    }
    return { x, y, rgb: channels.map(median) };
  });
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[(sorted.length - 1) >> 1];
}

const gdVec3 = (v) => `Vector3(${v[0]}, ${v[1]}, ${v[2]})`;
const gdColor = (c) => `Color(${c[0]}, ${c[1]}, ${c[2]})`;
/**
 * A GDScript string literal (quotes included) with the special characters
 * escaped, so a path containing a quote, backslash or newline produces valid
 * GDScript instead of a syntax error that never compiles the bootstrap.
 */
export const gdString = (s) =>
  `"${String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\t/g, '\\t')}"`;

/** Godot's editor preview sun and sky, added only where the scene has none of its own. */
export const PREVIEW_LIGHTING_GD = `# Node3DEditor::_node_added — two INDEPENDENT presence checks, by node type,
# with no regard for visibility.
func _contains(node: Node, want_light: bool) -> bool:
	if want_light:
		if node is DirectionalLight3D:
			return true
	elif node is WorldEnvironment:
		return true
	for child in node.get_children():
		if _contains(child, want_light):
			return true
	return false

func _apply_preview_lighting(target: Node) -> void:
	if not _contains(target, true):
		var sun := DirectionalLight3D.new()
		sun.light_color = Color(1, 1, 1)
		sun.light_energy = 1.0
		sun.shadow_enabled = true
		sun.directional_shadow_mode = DirectionalLight3D.SHADOW_PARALLEL_4_SPLITS
		sun.directional_shadow_max_distance = 100.0
		sun.transform = Transform3D(
			Basis.from_euler(Vector3(deg_to_rad(${PREVIEW_SUN_ALTITUDE_DEG}), deg_to_rad(${PREVIEW_SUN_AZIMUTH_DEG}), 0.0)),
			Vector3.ZERO
		)
		add_child(sun)

	if not _contains(target, false):
		var sky_material := ProceduralSkyMaterial.new()
		var sky_top := ${gdColor(PREVIEW_SKY_TOP)}
		var ground_bottom := ${gdColor(PREVIEW_GROUND_BOTTOM)}
		# Node3DEditor::_preview_settings_changed derives the horizon from the
		# two authored colours, then pushes it halfway to its own luminance.
		var hz: Color = sky_top.lerp(ground_bottom, 0.5)
		var hz_lum: float = hz.get_luminance() * 3.333
		hz = hz.lerp(Color(hz_lum, hz_lum, hz_lum), 0.5)
		sky_material.sky_top_color = sky_top
		sky_material.sky_horizon_color = hz
		sky_material.ground_bottom_color = ground_bottom
		sky_material.ground_horizon_color = hz
		sky_material.energy_multiplier = 1.0

		var sky := Sky.new()
		sky.sky_material = sky_material

		var env := Environment.new()
		env.background_mode = Environment.BG_SKY
		env.sky = sky
		env.tonemap_mode = Environment.TONE_MAPPER_FILMIC
		env.glow_enabled = true

		var world_env := WorldEnvironment.new()
		world_env.environment = env
		add_child(world_env)`;

/** What the bootstrap prints on stderr to warn about a capture, before each warning. */
const HARNESS_WARNING_PREFIX = 'godot-ref: ';

/** The lines of the engine's output that the bootstrap wrote to warn about its capture. */
export function harnessWarnings(output) {
  return output.split('\n').filter((line) => line.startsWith(HARNESS_WARNING_PREFIX));
}

/** One HOST_CALLS row for a write, a call or a wait for the preceding changes to render. */
function hostCallRow(call) {
  if (call.settle) return '["settle"]';
  if ('property' in call)
    return `["set", ${gdString(call.path)}, ${gdString(call.property)}, ${gdString(call.text)}]`;
  return `["call", ${gdString(call.path)}, ${gdString(call.method)}, [${call.args.map(gdString).join(', ')}]]`;
}

// GDScript rounds some decimal literals to an adjacent double, which can cross a frame boundary.
function shaderTimeExpression(seconds) {
  const bytes = Buffer.alloc(8);
  bytes.writeDoubleLE(seconds);
  return `PackedByteArray([${bytes.join(', ')}]).decode_double(0)`;
}

/**
 * The bootstrap scene's script: it instantiates the target scene, picks its 2D or 3D path and
 * writes one settled frame. `simSeconds` (`SETTLE_SIM_SECONDS`) is a parameter only so a test can
 * drive the refusal of a non-zero value, which neither side can honour. It governs the preview
 * path. `--no-previews` renders a live runtime, where the authored instant is not the question.
 */
export function bootstrapScript({
  scenePath,
  previews,
  simSeconds = SETTLE_SIM_SECONDS,
  camera,
  lookAt,
  frame,
  sceneCamera,
  sceneCameraPath,
  mode,
  out,
  boundsOut,
  modeOut,
  driftOut = null,
  rendererOut = '',
  fov,
  fovExplicit,
  canvas2DSize,
  layout2DSize = canvas2DSize,
  particles = PARTICLES_PROCESS_DEFAULT,
  shaderTime,
  hostCalls = [],
  gpuTimeFrames = 0,
  gpuTimeOut = '',
  resizeTo = [],
  viewCapture = null,
}) {
  if (simSeconds !== 0) {
    throw new Error(
      `settle contract asks for ${simSeconds}s of simulated time, and this harness cannot ` +
        'reach it as a WHOLE-SCENE quantity: the tree is paused before the scene is ever ' +
        'instantiated, so no simulated time accrues at all, and unpausing to accrue it ' +
        'would also fall every body and advance every animation past the authored pose. ' +
        'The previewer has no driveable elapsed-time hook to meet a scene-wide instant at ' +
        'either, so the pair would not be comparable even then. Simulated time is ' +
        'therefore advanced PER SUBSYSTEM, through whatever fixed-step API Godot itself ' +
        "exposes for it, so the instant is named in that subsystem's own units: an " +
        "emitter's `preprocess` is one such advance and is serialised in the file; " +
        '`--particles <seconds>` is the same advance asked for from outside.'
    );
  }
  const rootWindow = mode === ROOT_WINDOW_MODE;
  const inGame = mode === IN_GAME_MODE;
  // Step the empty renderer. A process step would also move the scene's particles and transform relays.
  const startClock =
    shaderTime === undefined
      ? ''
      : `\tEngine.time_scale = 0.0
	RenderingServer.force_draw(false, ${shaderTimeExpression(shaderTime)})
`;
  // node.cpp:1709
  const waitForRoot = rootWindow || inGame ? '\tawait get_tree().process_frame\n' : '';
  // A positive double divisor whose remainder rounds to exactly zero in a float shader uniform.
  const pinShaderTime =
    gpuTimeFrames === 0 && shaderTime === undefined
      ? `\tProjectSettings.set_setting(${gdString(TIME_ROLLOVER_SETTING)}, 1e-50)\n`
      : '';
  const holdTimeScale = gpuTimeFrames > 0 ? '_hold_time_scale()' : 'Engine.time_scale = 0.0';
  const checkKind = viewCapture
    ? '\tif kind != "3d":\n\t\t_capture_error("expected a 3D scene")\n\t\tget_tree().quit(1)\n\t\treturn\n'
    : '';
  const restore = viewCapture?.restore;
  const restoreNodes = restore ? '\tif not _restore_nodes(target):\n\t\treturn\n' : '';
  const restoreCamera = restore ? '\tif not _restore_camera(get_viewport()):\n\t\treturn\n' : '';
  const beforeWait = viewCapture ? '\tif not _begin_capture(get_viewport()):\n\t\treturn\n' : '';
  const afterSave = viewCapture
    ? `\t_finish_capture(get_viewport(), target, [${viewCapture.nodes.map(gdString).join(', ')}], ${gdString(viewCapture.out)})\n`
    : gpuTimeFrames > 0
      ? '\tawait _record_gpu_time(get_viewport(), target)\n'
      : '';
  return `extends Node3D

const SCENE_PATH := ${gdString(scenePath)}
# The editor's semantics: preview lighting, frozen logic, no 2D over 3D. The game has none of them.
const PREVIEWS := ${previews && !inGame ? 'true' : 'false'}
const IN_GAME := ${inGame ? 'true' : 'false'}
const OUT := ${gdString(out)}
const BOUNDS_OUT := ${gdString(boundsOut ?? '')}
const MODE_OUT := ${gdString(modeOut)}
# Empty on the root-window arm: there is nothing nested there to compare the
# root window against, so a report would be the capture measured against itself.
const DRIFT_OUT := ${gdString(rootWindow ? '' : (driftOut ?? ''))}
const RENDERER_OUT := ${gdString(rendererOut)}
const ROOT_WINDOW := ${rootWindow ? 'true' : 'false'}
const ROOT_ONLY_PROPERTIES := [
${ROOT_ONLY_VIEWPORT_PROPERTIES.map(({ property }) => `\t"${property}",`).join('\n')}
]
const MODE := "${mode}"
const SCENE_CAMERA := ${sceneCamera ? 'true' : 'false'}
const SCENE_CAMERA_PATH := ${gdString(sceneCameraPath ?? '')}
const FOV := ${fov}
const PARTICLES_PROCESS := ${particles === PARTICLES_SETTLE ? 0 : particles}
const PARTICLES_SETTLE := ${particles === PARTICLES_SETTLE ? 'true' : 'false'}
const CANVAS_2D_SIZE := Vector2i(${canvas2DSize.width}, ${canvas2DSize.height})
const LAYOUT_2D_SIZE := Vector2i(${layout2DSize.width}, ${layout2DSize.height})
const RESIZES: Array[Vector2i] = [${resizeTo.map(({ width, height }) => `Vector2i(${width}, ${height})`).join(', ')}]
const FOG_JITTER_CYCLE_FRAMES := ${FOG_JITTER_CYCLE_FRAMES}
# A forced draw advances the rasteriser without incrementing Engine.get_frames_drawn().
const FOG_FRAME_NUMBER_LEAD := ${shaderTime === undefined ? 2 : 3}
const FOG_HISTORY_MAX_CYCLES := ${FOG_HISTORY_MAX_CYCLES}
const RENDER_QUIET_FRAMES := ${RENDER_QUIET_FRAMES}
const RENDER_QUIET_MSEC := ${RENDER_QUIET_MSEC}
const NEVER_SETTLES_CAPTURE_FRAME := ${NEVER_SETTLES_CAPTURE_FRAME}
# Host operations in order. Only --set and --call carry a path, a name and Variant arguments.
const HOST_CALLS := [
${hostCalls.map((call) => `\t${hostCallRow(call)},`).join('\n')}
]
const CONVERGENCE_FRAMES := ${CONVERGENCE_FRAMES}
${gpuTimeScript({ frames: gpuTimeFrames, out: gpuTimeOut })}${viewCapture ? VIEW_PROBE : ''}${restore ? restoreScript(restore, gdString) : ''}

# Set by a refusal inside the render, so the ONE quit() below carries a non-zero
# exit code. A mid-walk quit() would be reset to 0 by that same call.
var _refused := false
var _capture_frame := NEVER_SETTLES_CAPTURE_FRAME

func _ready() -> void:
${startClock}	# A fixed seed, because a GPUParticles3D without use_fixed_seed takes its seed from
	# Math::rand() (gpu_particles_3d.cpp:438-439), and Godot seeds that from the clock.
	seed(0)
${pinShaderTime}	# This is where the settle contract is honoured. SETTLE_SIM_SECONDS is 0, and
	# pausing BEFORE the scene is instantiated is how the reference advances
	# exactly that much of the scene's own clock — the same instant the previewer
	# captures at. Nothing later can put simulated time back, so it has to be
	# first; the generator refuses any other value outright rather than emit a
	# pause that no longer means what this comment says.
	#
	# Pausing also deactivates the physics servers, so no body is ever stepped
	# and no state callback ever fires. Set here, not after add_child(), because
	# entering the tree is itself enough to schedule the first step. See
	# _freeze_game_logic() for why this is the catch-all.
	#
	# Gated on PREVIEWS, which is what selects between the harness's two jobs:
	# the default mirrors the Node3D EDITOR, which never runs game logic, so the
	# authored pose is the whole point. --no-previews asks for true RUNTIME
	# semantics, and a runtime that never steps physics is not a runtime — a
	# body is supposed to fall there.
	# The game is paused too: time stays 0, so a player that starts on ready shows its first frame.
	if PREVIEWS or IN_GAME:
		get_tree().paused = true
${gpuTimeFrames > 0 ? '\t\t_hold_time_scale()\n' : ''}	var target: Node = load(SCENE_PATH).instantiate()
	# Before ANY add_child: entering the tree is what fires _ready.
	if PREVIEWS or IN_GAME:
		_prepare_preview_tree(target)
	var kind := _render_kind(target)
	# Written before the render, so a run that dies mid-frame still says which
	# path it took — the caller pairs our image with the previewer's on it. Both
	# 2D arms draw the SAME rectangle and so report the same "2d": which viewport
	# composed it is the harness's business, not the pairing's.
	_write_mode(kind)
${checkKind}	# A 2D emitter's first draw steps by the frame's delta (cpu_particles_2d.cpp:742-761), its frozen pose by zero.
	if kind == "2d" and (PARTICLES_PROCESS > 0.0 or PARTICLES_SETTLE):
		${holdTimeScale}
${waitForRoot}	match kind:
		"in-game":
			await _render_in_game(target)
		"2d":
			if ROOT_WINDOW:
				await _render_2d_root(target)
			else:
				await _render_2d(target)
		_:
			await _render_3d(target)
	get_tree().quit(1 if _refused else 0)

# A host's writes and calls, as the scene's set and call give them, in the order given.
func _apply_host_calls(target: Node) -> void:
	for entry in HOST_CALLS:
		if entry[0] == "settle":
			var modes := {}
			if PREVIEWS:
				_freeze_game_logic(target, modes)
			else:
				_keep_soft_body_boxes(target)
			await _converge(target.get_viewport())
			# The next edit can change an ancestor's mode. Restore inheritance before applying it.
			for changed in modes:
				if is_instance_valid(changed):
					changed.process_mode = modes[changed]
			continue
		var node := target.get_node_or_null(NodePath(entry[1]))
		if node == null:
			printerr("--", entry[0], " names no node: ", entry[1])
			_refused = true
			continue
		if entry[0] == "set":
			node.set(entry[2], str_to_var(entry[3]))
		else:
			node.callv(entry[2], entry[3].map(func(text): return str_to_var(text)))

var _held_soft_bodies := []

# The editor never resets the transform of the body, which would move its children (soft_body_3d.cpp:285-297).
func _hold_soft_body(body: SoftBody3D) -> void:
	if body in _held_soft_bodies:
		return
	var authored := body.transform
	var is_top_level := body.top_level
	body.force_update_transform()
	body.set_notify_transform(false)
	body.top_level = is_top_level
	body.transform = authored
	if _held_soft_bodies.is_empty():
		# A lambda here aborts the engine as it quits.
		RenderingServer.frame_pre_draw.connect(_draw_held_soft_bodies)
	_held_soft_bodies.append(body)

func _draw_held_soft_bodies() -> void:
	for body in _held_soft_bodies.filter(is_instance_valid):
		RenderingServer.instance_set_transform(body.get_instance(), body.global_transform)

func _render_kind(target: Node) -> String:
	if IN_GAME:
		return "in-game"
	var two_d := MODE == "2d" or MODE == "${ROOT_WINDOW_MODE}" or (MODE == "auto" and _is_canvas_scene(target))
	return "2d" if two_d else "3d"

# A CanvasLayer is a plain Node, and it draws only the CanvasItems below it.
func _is_canvas_scene(target: Node) -> bool:
	return target is CanvasItem or target is CanvasLayer

func _render_3d(target: Node) -> void:
	# Before the enter-tree _update_internal that spends the request (cpu_particles_3d.cpp:1354):
	# the paused tree runs no internal process to spend it later.
	_advance_particles(target)
	add_child(target)
	await _apply_host_calls(target)
${restoreNodes}	if PREVIEWS:
		_freeze_game_logic(target)
		_hide_2d()
		_apply_preview_lighting(target)
	# A refusal must not reach _place_camera: rendering nothing is the whole point.
	if not _build_csg(target):
		return
	if not PREVIEWS:
		_keep_soft_body_boxes(target)
	_place_camera(target)
${restoreCamera}${beforeWait}	for size in RESIZES:
		await _converge(get_viewport())
		get_window().size = size
	await _converge(get_viewport())
	_save_capture(get_viewport())
${afterSave}	_write_bounds(target)

func _save_capture(source: Viewport) -> void:
	_viewport_image(source).save_png(OUT)

# The previewer's 2D frame sits at the stage's origin. A timed stage smaller than the project
# rect keeps its own size: a region past the image fills with blank pixels (image.cpp get_region).
func _save_project_rect(source: Viewport) -> void:
	_viewport_image(source).get_region(Rect2i(Vector2i.ZERO, LAYOUT_2D_SIZE.min(CANVAS_2D_SIZE))).save_png(OUT)

# The 8-bit picture of a viewport, as the screen shows it.
func _viewport_image(source: Viewport) -> Image:
	_write_renderer(source)
	var image := source.get_texture().get_image()
	if source.use_hdr_2d:
		_store_as_screen_does(image)
	# A window shows an opaque viewport's colour alone, but GLES3 blends a subtracting surface's alpha into it.
	if not source.transparent_bg:
		image.convert(Image.FORMAT_RGB8)
	return image

# Converted as floats: Image.linear_to_srgb reads 8-bit images alone and would round before it converts.
func _store_as_screen_does(image: Image) -> void:
	image.convert(Image.FORMAT_RGBAF)
	# rasterizer_gles3.cpp:392, renderer_compositor_rd.cpp:98
	var is_linear := RenderingServer.get_current_rendering_method() != "gl_compatibility"
	var values := image.get_data().to_float32_array()
	for index in values.size():
		if index % 4 != 3:
			values[index] = _nearest_step(_linear_to_srgb_value(values[index]) if is_linear else values[index])
	image.set_data(image.get_width(), image.get_height(), false, Image.FORMAT_RGBAF, values.to_byte_array())
	image.convert(Image.FORMAT_RGBA8)

# The centre of the value's 8-bit step: Image.convert truncates, and the screen stores the nearest step.
func _nearest_step(value: float) -> float:
	return (roundf(clampf(value, 0.0, 1.0) * 255.0) + 0.5) / 255.0

# Color.linear_to_srgb for one channel, clamped at 0 as the 8-bit store clamps.
func _linear_to_srgb_value(value: float) -> float:
	value = maxf(value, 0.0)
	return 12.92 * value if value < 0.0031308 else 1.055 * pow(value, 1.0 / 2.4) - 0.055

# A 2D scene has nothing to point a camera at: Godot draws it through the
# canvas transform, and a Control resolves its anchors against the PROJECT
# VIEWPORT rectangle (control.cpp:700). The SubViewport is the previewer's 2D
# stage, as the editor's viewport is its panel: lights cull against that whole
# view (renderer_viewport.cpp:390), and the picture keeps the project rect at
# the origin. No preview sun or environment: those are Node3DEditor's, and 2D
# lighting is a scene's own business.
func _render_2d(target: Node) -> void:
	var vp := SubViewport.new()
	vp.size = CANVAS_2D_SIZE
	# The bigger stage keeps the project rect for layout (viewport.cpp:1212).
	if LAYOUT_2D_SIZE != CANVAS_2D_SIZE:
		vp.size_2d_override = LAYOUT_2D_SIZE
	vp.render_target_update_mode = SubViewport.UPDATE_ALWAYS
	# The root embeds subwindows and a SubViewport does not, so without this a Window
	# in the scene embeds in the root, outside the capture (window.cpp:1400-1420).
	vp.gui_embed_subwindows = true
	add_child(vp)
	_report_root_only_drift(vp)
	if not SCENE_CAMERA:
		_disable_2d_cameras(target)
	vp.add_child(target)
	_advance_particles(target)
	await _apply_host_calls(target)
	if PREVIEWS:
		_freeze_game_logic(target)
	await _converge(vp)
	_save_project_rect(vp)
${gpuTimeFrames > 0 ? '\tawait _record_gpu_time(vp, target)\n' : ''}
# THE SECOND 2D ARM. Godot hands several viewport settings to SceneTree's root
# Window and to nothing else, so nothing composed inside a SubViewport can
# observe them and _render_2d's picture is the class default's, not the
# project's. This one makes the scene the root window's OWN scene — the same
# add_child SceneTree performs for a project's main scene
# (scene/main/scene_tree.cpp:1738-1739) — so the values in force are the ones
# the project set.
#
# The rectangle is unchanged: the generated project.godot pins the window to
# the project viewport size for this arm, so both arms capture the same frame
# and a probe coordinate means the same thing in each. That pinning is also why
# _render_2d stays the DEFAULT — it owns its rectangle outright, with no window
# manager, screen size or override able to reach it, which is what makes the
# capture reproducible under xvfb. This arm's caller checks the written image
# is exactly that rect rather than trusting the window to have obeyed.
func _render_2d_root(target: Node) -> void:
	if not SCENE_CAMERA:
		_disable_2d_cameras(target)
	get_tree().root.add_child(target)
	_advance_particles(target)
	await _apply_host_calls(target)
	if PREVIEWS:
		_freeze_game_logic(target)
	await _converge(get_tree().root)
	_save_capture(get_tree().root)
${gpuTimeFrames > 0 ? '\tawait _record_gpu_time(get_tree().root, target)\n' : ''}
# What the nested capture CANNOT answer, reported rather than guessed at.
#
# Reads both viewports' LIVE values instead of re-deriving Godot's per-property
# defaults here: the root window has already been handed the project's values by
# the time _ready runs, and the fresh SubViewport has whatever Viewport's own
# constructor gave it. Comparing the two needs no copy of either table and stays
# correct if a future engine starts propagating one of these.
#
# Every name is proved to exist on BOTH viewports first. Object.get() returns
# null for a name the engine does not expose, and two nulls compare equal — so a
# stale name would report agreement, which is the exact silence this exists to
# end.
func _report_root_only_drift(vp: Viewport) -> void:
	if DRIFT_OUT == "":
		return
	var root := get_tree().root
	var drift: Array = []
	var missing: Array = []
	for property: String in ROOT_ONLY_PROPERTIES:
		if not _has_property(root, property) or not _has_property(vp, property):
			missing.append(property)
			continue
		var root_value: Variant = root.get(property)
		var nested_value: Variant = vp.get(property)
		if root_value != nested_value:
			drift.append({
				"property": property,
				"root": var_to_str(root_value),
				"nested": var_to_str(nested_value),
			})
	if drift.is_empty() and missing.is_empty():
		return
	var file := FileAccess.open(DRIFT_OUT, FileAccess.WRITE)
	if file == null:
		return
	file.store_string(JSON.stringify({"drift": drift, "missing": missing}))
	file.close()

func _has_property(object: Object, property: String) -> bool:
	for info: Dictionary in object.get_property_list():
		if info["name"] == property:
			return true
	return false

# An enabled Camera2D becomes current the moment it enters the tree and offsets
# the whole canvas transform. The previewer ignores a scene's camera (Godot's
# editor keeps its own view and draws the node as a gizmo), so the reference has
# to as well — disabled BEFORE the subtree is added, since a camera that has
# already claimed the viewport leaves its offset behind.
func _disable_2d_cameras(node: Node) -> void:
	var camera := node as Camera2D
	if camera != null:
		camera.enabled = false
	for child in node.get_children():
		_disable_2d_cameras(child)

# The reference must show the AUTHORED pose, not a running game. The frames
# _converge() steps would otherwise let physics FALL a body and autoplay /
# AnimationTree clips ADVANCE past their rest pose — i.e. carry the scene past
# the instant the settle contract names. The Node3DEditor preview our previewer
# mirrors never runs game logic, so we stop it before converging.
#
# The catch-all is SceneTree.paused, set before the scene is ever instantiated:
# SceneTree::set_pause() calls PhysicsServer3D/2D::set_active(false), so the
# servers never step and never fire a state callback. That covers every physics
# node at once — including ones that move something OTHER than themselves, which
# a per-type freeze cannot. VehicleBody3D is the case that proved it: freezing
# the body left it in place, but VehicleBody3D::_body_state_changed() still ran
# and repositioned its VehicleWheel3D children to
# hardPoint + wheelDirection * suspensionLength, dropping every wheel by the
# suspension rest length. Pausing removes the callback that did it.
#
# The per-type calls below remain for the non-physics drivers pause does not
# reach — an AnimationPlayer's queued autoplay, an AnimationTree's graph — and
# for SoftBody3D, whose integration the pause covers but whose disabled
# process_mode also pins it if a future Godot changes that, and whose
# disable_mode REMOVE keeps it out of the physics space as the editor does.
# GPUParticles are left alone here: their preprocessed burst is the authored look, not running logic.
# --particles asks for more of it through _advance_particles.
#
# Both halves — this walk and the pause — are gated on PREVIEWS together, so
# "editor" and "runtime" stay two whole answers rather than a mixture. Stopping
# an AnimationPlayer in a render that is meant to show the running game is the
# same mistake as pausing its physics.
# The editor does not run a plain script, so neither does the reference.
#
# The pause below already stops every driver that RUNS over time — physics,
# AnimationPlayer, AnimationTree — but _ready fires on entering the tree
# whatever the pause says, and that one call is enough for a script to hide a
# node, fill a menu from a data file, overwrite an authored value, or replace
# a label's whole text. The reference then shows a scene the .tscn does not
# describe, and every one of those differences reads as a renderer gap.
#
# @tool is the exception the editor itself makes: EditorNode runs a tool
# script's _ready, so a reference that mirrors the editor has to as well.
# Script::is_tool() is the same flag the editor tests.
#
# set_script(null) leaves the node as its NATIVE class, which is exactly what a
# scene stores for a scripted node (type="Range" plus script = ...) and
# exactly what this previewer draws for one.
#
# Gated on PREVIEWS with the rest of the editor-vs-runtime axis: --no-previews
# asks for a running game, and a game runs its scripts.
# The game view runs no script, so IN_GAME removes a @tool script too.
func _prepare_preview_tree(node: Node) -> void:
	var script: Script = node.get_script()
	if script != null and (IN_GAME or not script.is_tool()):
		node.set_script(null)
	# The editor skips the enabler's ENTER_TREE (visible_on_screen_notifier_2d.cpp:211-225, _3d.cpp:168-182).
	if PREVIEWS and (node is VisibleOnScreenEnabler2D or node is VisibleOnScreenEnabler3D):
		node.enable_node_path = NodePath()
	for child in node.get_children():
		_prepare_preview_tree(child)

func _freeze_game_logic(node: Node, modes: Dictionary = {}) -> void:
	if node is AnimationPlayer:
		(node as AnimationPlayer).stop()
	if node is AnimationTree:
		(node as AnimationTree).active = false
	if node is SoftBody3D:
		# REMOVE first: KEEP_ACTIVE keeps the disabled node in the physics space, where Jolt
		# rewrites its normals each frame, which the editor never does (soft_body_3d.cpp:459-478).
		(node as SoftBody3D).disable_mode = SoftBody3D.DISABLE_MODE_REMOVE
		_hold_soft_body(node)
		_override_process_mode(node, Node.PROCESS_MODE_DISABLED, modes)
	if node is Skeleton2D:
		_keep_stack_running(node as Skeleton2D, modes)
	for child in node.get_children():
		_freeze_game_logic(child, modes)

# The editor runs the stack on the bones (skeleton_2d.cpp:630-639) without changing its children's modes.
func _keep_stack_running(skeleton: Skeleton2D, modes: Dictionary = {}) -> void:
	if skeleton.get_modification_stack() == null:
		return
	_override_process_mode(skeleton, Node.PROCESS_MODE_ALWAYS, modes)

# An attached node inherits from the nearest process owner. The root cannot inherit (node.cpp:113-121,906-931).
func _effective_process_mode(node: Node) -> Node.ProcessMode:
	while node.process_mode == Node.PROCESS_MODE_INHERIT:
		node = node.get_parent()
	return node.process_mode

# Keep the capture override on this node. A soft body's emitters still need the mode they inherited.
func _override_process_mode(node: Node, mode: Node.ProcessMode, modes: Dictionary = {}) -> void:
	if node.process_mode == mode:
		return
	var original := _effective_process_mode(node)
	modes.get_or_add(node, node.process_mode)
	for child in node.get_children():
		if child.process_mode == Node.PROCESS_MODE_INHERIT:
			modes.get_or_add(child, child.process_mode)
			child.process_mode = original
	node.process_mode = mode

# The root's own scene, so the project's clear colour, environment and window apply.
func _render_in_game(target: Node) -> void:
	_advance_particles(target)
	get_tree().root.add_child(target)
	await _apply_host_calls(target)
	_run_skeleton_stacks(target)
	await _converge(get_tree().root)
	_save_window_capture(get_tree().root)

# The window as the screen shows it: the root's target where the window attaches it, scaled with the
# blit's nearest filter (rasterizer_gles3.cpp:440), on the black the blit clears to (:420).
func _save_window_capture(root: Window) -> void:
	var target := _viewport_image(root)
	var rect := _attach_rect(root, target.get_size())
	var window := Image.create(root.size.x, root.size.y, false, target.get_format())
	window.fill(Color.BLACK)
	target.resize(rect.size.x, rect.size.y, Image.INTERPOLATE_NEAREST)
	window.blit_rect(target, Rect2i(Vector2i.ZERO, rect.size), rect.position)
	window.save_png(OUT)

# The rect window.cpp:1327-1348 attaches the target to. The final transform starts with the window
# transform (window.cpp:3110), whose scale only the viewport mode sets.
func _attach_rect(root: Window, target_size: Vector2i) -> Rect2i:
	var final := root.get_final_transform()
	var size := Vector2(target_size)
	if root.content_scale_mode == Window.CONTENT_SCALE_MODE_VIEWPORT:
		size = final.basis_xform(size)
	return Rect2i(Vector2i(final.origin.round()), Vector2i(size.round()))

# The pause would stop a modification stack, which the game runs (skeleton_2d.cpp:630-639).
func _run_skeleton_stacks(node: Node) -> void:
	if node is Skeleton2D:
		_keep_stack_running(node as Skeleton2D)
	for child in node.get_children():
		_run_skeleton_stacks(child)

# The editor keeps the edited scene under the 2D editor's viewport, which draws
# no 3D (editor_node.cpp:8648-8652). Every CanvasItem and CanvasLayer draws on
# that viewport's canvas, so the 3D editor view shows none of them.
func _hide_2d() -> void:
	RenderingServer.viewport_set_disable_2d(get_viewport().get_viewport_rid(), true)

# EDITOR-MODE PARTICLES. The pause above stops game logic, which is what the
# Node3D editor does — except for one thing it does NOT do: particles keep
# running there. CPUParticles2D::_notification's ENTER_TREE arm is a bare
# set_process_internal(emitting) (cpu_particles_2d.cpp:1262) with no
# is_editor_hint guard, so an emitter animates while you look at the scene, and
# a reference that draws a paused frame 0 draws a pose nobody in the editor
# sees. Only INTERNAL_PROCESS is pause-gated, though — NOTIFICATION_DRAW is not,
# and its "if (emitting && time == 0)" arm calls _update_internal() exactly once,
# at first draw (:1279-1282). That single call is the seam this uses.
#
# request_particles_process() is Godot's own API for "advance this emitter by N
# seconds inside one frame" (cpu_particles_2d.cpp:630, and the identical
# CPUParticles3D::request_particles_process). _update_internal picks the request
# up as todo, ADDS any authored pre_process_time on top (:727-731), and spends
# the sum through the SAME loop preprocess alone would use —
# while (todo > 0) { _particles_process(frame_time); todo -= frame_time; }
# (:733-736) — at the emitter's own frame_time, with speed_scale forced to 1 and
# the last step overshooting rather than being shortened. So the instant this
# reaches is defined entirely by the engine; the harness contributes only the
# number of seconds, and the caller names that.
#
# Asked for BEFORE any frame runs, because _update_internal zeroes
# _requested_process_time on the way past: it is a one-shot request, not a rate.
# Not gated on PREVIEWS — the pause is what makes it a single deterministic
# advance, but a caller who asks for N seconds of --no-previews runtime means
# the same N seconds.
#
# A 3D emitter spends the request at its enter-tree _update_internal
# (cpu_particles_3d.cpp:1354), so _render_3d asks BEFORE add_child; the 2D arms
# ask after, and the first draw spends it.
#
# Every emitter, whose pose the previewer draws. A GPU emitter spends the request on its
# first update, on top of an authored pre_process_time (particles_storage.cpp:1542-1544).
func _advance_particles(node: Node) -> void:
	if PARTICLES_PROCESS <= 0.0 and not PARTICLES_SETTLE:
		return
	_for_each_emitter(node, _advance_emitter)

# A tool script can have a method of the same name on a node that must stay paused.
func _for_each_emitter(node: Node, visit: Callable) -> void:
	if ClassDB.class_has_method(node.get_class(), "request_particles_process"):
		visit.call(node)
	for child in node.get_children():
		_for_each_emitter(child, visit)

func _advance_emitter(emitter: Node) -> void:
	if PARTICLES_SETTLE:
		_take_preview_seed(emitter)
	emitter.request_particles_process(_settle_seconds(emitter) if PARTICLES_SETTLE else PARTICLES_PROCESS)

# settleSeconds() in process.ts: an authored preprocess, which Godot adds itself, else one lifetime,
# half of one for a one_shot burst.
func _settle_seconds(emitter: Node) -> float:
	if emitter.preprocess > 0.0:
		return 0.0
	return emitter.lifetime * (0.5 if emitter.one_shot else 1.0)

# DEFAULT_PREVIEW_SEED: an emitter without a fixed seed takes Math::rand() in Godot.
func _take_preview_seed(emitter: Node) -> void:
	if not emitter.use_fixed_seed:
		emitter.use_fixed_seed = true
		emitter.seed = 0

# CONVERGENCE: these frames exist so the picture stops moving. An import lands,
# the first draw completes and shaped text measures. They carry no simulated
# time, because the tree is paused before the scene exists. Transform
# notifications still run in them, so a relay cycle moves, but the render wait
# ends a scene that never settles at NEVER_SETTLES_CAPTURE_FRAME, whatever this
# count is. Our side reaches the same standstill by screenshots until two are
# byte-identical.
func _converge(source: Viewport) -> void:
	for _i in CONVERGENCE_FRAMES:
		await get_tree().process_frame
	await RenderingServer.frame_post_draw
	await _await_reflection_probe_captures(source)
${viewCapture ? '\t_settled = await _await_rendered(source, _capture_frame)\n\tif _settled:' : '\tif await _await_rendered(source, _capture_frame):'}
		await _await_last_fog_jitter(source)
	# A resize or a host edit gets a new wait even if the preceding picture used every frame.
	_capture_frame = Engine.get_process_frames() + NEVER_SETTLES_CAPTURE_FRAME

# An UPDATE_ONCE ReflectionProbe renders its faces in one frame, then filters one
# roughness layer per frame: at most roughness_layers frames in all on Forward+
# (renderer_rd/storage_rd/light_storage.cpp:1525,1661-1668), and 1 + 8 on
# Compatibility (drivers/gles3/storage/light_storage.cpp:832-833,1026-1033). The
# scene renders one such probe at a time (renderer_scene_cull.cpp:3739-3751).
const COMPATIBILITY_PROBE_FRAMES := 9

func _await_reflection_probe_captures(source: Viewport) -> void:
	var layers: int = ProjectSettings.get_setting("rendering/reflections/sky_reflections/roughness_layers")
	var probes := source.find_children("*", "ReflectionProbe", true, false) \
		.filter(func(probe): return probe.update_mode == ReflectionProbe.UPDATE_ONCE)
	for _frame in probes.size() * maxi(layers, COMPATIBILITY_PROBE_FRAMES):
		await RenderingServer.frame_post_draw

# The quiet window and each kind of pending work are described in render-wait.md.
func _await_rendered(source: Viewport, last_frame: int) -> bool:
	var period := FOG_JITTER_CYCLE_FRAMES if _has_fog_history(source) else 1
	if not (PREVIEWS or IN_GAME) and not _has_frame_history(source):
		return true
	${holdTimeScale}
	var pictures: Array[PackedByteArray] = []
	var pending := _pending_work()
	var movers := _transformed_nodes(source)
	var transforms := _global_transforms(movers)
	var quiet := 0
	var quiet_since := Time.get_ticks_msec()
	while Engine.get_process_frames() < last_frame:
		await RenderingServer.frame_post_draw
		# Raw texels: equal pictures stay equal after the HDR conversion, which would cost a pass per frame.
		var picture := source.get_texture().get_image().get_data()
		var now_pending := _pending_work()
		var now_transforms := _global_transforms(movers)
		var repeats := pictures.size() == period and picture == pictures[0]
		if repeats and now_pending == pending and now_transforms == transforms:
			quiet += 1
		else:
			quiet = 0
			quiet_since = Time.get_ticks_msec()
		if quiet >= RENDER_QUIET_FRAMES and Time.get_ticks_msec() - quiet_since >= RENDER_QUIET_MSEC:
			return true
		pending = now_pending
		transforms = now_transforms
		pictures.append(picture)
		if pictures.size() > period:
			pictures.pop_front()
	printerr("${HARNESS_WARNING_PREFIX}the picture did not settle, so it is captured as it stands")
	return false

# Every Node3D and CanvasItem the captured viewport holds, whose global transforms the wait reads.
func _transformed_nodes(source: Viewport) -> Array[Node]:
	var nodes: Array[Node] = []
	for node in source.find_children("*", "", true, false):
		if node is Node3D or node is CanvasItem:
			nodes.append(node)
	return nodes

# The global transform of each node, in order. A transform that still moves in a paused tree comes
# from a notification loop such as a relay cycle, which the picture misses once it leaves the view.
func _global_transforms(nodes: Array[Node]) -> Array:
	var transforms := []
	for node in nodes:
		transforms.append(node.global_transform if node is Node3D else (node as CanvasItem).get_global_transform())
	return transforms

# What the renderer has queued or allocated, which changes while work is still pending.
func _pending_work() -> Array[int]:
	var queued := 0
	for info in [
		RenderingServer.RENDERING_INFO_PIPELINE_COMPILATIONS_CANVAS,
		RenderingServer.RENDERING_INFO_PIPELINE_COMPILATIONS_MESH,
		RenderingServer.RENDERING_INFO_PIPELINE_COMPILATIONS_SURFACE,
		RenderingServer.RENDERING_INFO_PIPELINE_COMPILATIONS_DRAW,
		RenderingServer.RENDERING_INFO_PIPELINE_COMPILATIONS_SPECIALIZATION,
	]:
		queued += RenderingServer.get_rendering_info(info)
	return [queued, RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TEXTURE_MEM_USED)]

func _has_frame_history(source: Viewport) -> bool:
	var environment := _environment_in_effect(source)
	return environment != null and (environment.ssil_enabled or _has_fog_history(source))

# A still view's fog repeats every 16 frames, so the capture lands on the frame that samples the
# last jitter (fog.cpp:613), the frame the previewer shows. frame_post_draw fires before
# frames_drawn counts the draw, and the rasterizer's count starts at 1 (renderer_compositor_rd.cpp:109,164).
func _await_last_fog_jitter(source: Viewport) -> void:
	if not _has_fog_history(source):
		return
	while (Engine.get_frames_drawn() + FOG_FRAME_NUMBER_LEAD) % FOG_JITTER_CYCLE_FRAMES != FOG_JITTER_CYCLE_FRAMES - 1:
		await RenderingServer.frame_post_draw

func _has_fog_history(source: Viewport) -> bool:
	var environment := _environment_in_effect(source)
	return environment != null and environment.volumetric_fog_enabled \
		and environment.volumetric_fog_temporal_reprojection_enabled

# Camera3D.environment overrides the world's, which falls back to the project's.
func _environment_in_effect(source: Viewport) -> Environment:
	var camera := source.get_camera_3d()
	if camera != null and camera.environment != null:
		return camera.environment
	var world := source.find_world_3d()
	if world == null:
		return null
	return world.environment if world.environment != null else world.fallback_environment

# The method, driver and device that drew this frame, which the caller compares
# with the ones it asked for: a fallback renders without failing.
func _write_renderer(source: Viewport) -> void:
	if RENDERER_OUT == "":
		return
	var file := FileAccess.open(RENDERER_OUT, FileAccess.WRITE)
	if file == null:
		return
	file.store_string(JSON.stringify({
		"version": Engine.get_version_info().string,
		"method": RenderingServer.get_current_rendering_method(),
		"driver": RenderingServer.get_current_rendering_driver_name(),
		"adapter": RenderingServer.get_video_adapter_name(),
		"lpNumThreads": OS.get_environment("LP_NUM_THREADS") if OS.has_environment("LP_NUM_THREADS") else null,
		"viewport": {
			"size": [source.get_texture().get_width(), source.get_texture().get_height()],
			"visible": _render_info(source, Viewport.RENDER_INFO_TYPE_VISIBLE),
			"shadow": _render_info(source, Viewport.RENDER_INFO_TYPE_SHADOW),
			"canvas": _render_info(source, Viewport.RENDER_INFO_TYPE_CANVAS),
		},
	}))
	file.close()

# Preserve each backend's counters. GLES3 includes shadow draws in the visible draw count.
func _render_info(source: Viewport, kind: Viewport.RenderInfoType) -> Dictionary:
	return {
		"objects": source.get_render_info(kind, Viewport.RENDER_INFO_OBJECTS_IN_FRAME),
		"primitives": source.get_render_info(kind, Viewport.RENDER_INFO_PRIMITIVES_IN_FRAME),
		"drawCalls": source.get_render_info(kind, Viewport.RENDER_INFO_DRAW_CALLS_IN_FRAME),
	}

func _write_mode(kind: String) -> void:
	if MODE_OUT == "":
		return
	var file := FileAccess.open(MODE_OUT, FileAccess.WRITE)
	if file == null:
		return
	file.store_string(kind)
	file.close()

func _write_bounds(target: Node) -> void:
	if BOUNDS_OUT == "":
		return
	var b := _scene_bounds(target)
	var file := FileAccess.open(BOUNDS_OUT, FileAccess.WRITE)
	if file == null:
		return
	file.store_string(JSON.stringify({
		"position": [b.position.x, b.position.y, b.position.z],
		"size": [b.size.x, b.size.y, b.size.z],
	}))
	file.close()

# modules/csg/csg_shape.cpp:222,507: node_aabb is written only by the DEFERRED
# update_shape, so before the first frame every CSG node reports an empty box
# and _place_camera frames the union of their ORIGINS instead of their solids.
# False is a refusal: the caller must render nothing.
func _build_csg(node: Node) -> bool:
	# csg_shape.cpp:470,507 — _get_brush() recurses into every visible child and
	# writes its node_aabb, so the ROOT's build is what fills a contributor's box;
	# update_shape() returns immediately off the root (:568-570).
	if node is CSGShape3D and (node as CSGShape3D).is_root_shape():
		# Bound behind DISABLE_DEPRECATED; refuse rather than render a camera placed
		# from empty AABBs, which looks like an ordinary reference picture.
		if not node.has_method("_update_shape"):
			push_error("CSGShape3D._update_shape is unavailable; cannot build CSG before the camera")
			_refused = true
			return false
		node.call("_update_shape")
	for child in node.get_children():
		if not _build_csg(child):
			return false
	return true

${PREVIEW_LIGHTING_GD}

var _framed_camera: Camera3D
var _framed_target: Node
var _framed_bounds: AABB
# Null until the first frame.
var _last_bounds: Variant = null

func _frame_target(cam: Camera3D, target: Node) -> void:
	_framed_camera = cam
	_framed_target = target
	_fit_framed_camera(_scene_bounds(target))
	# frame_pre_draw follows the last transform flush of its frame (scene_tree.cpp:721).
	RenderingServer.frame_pre_draw.connect(_follow_framed_target)

func _follow_framed_target() -> void:
	var bounds := _scene_bounds(_framed_target)
	# A chain of relays can settle in a later frame. A cycle has no settled bounds to fit.
	var is_settled: bool = _last_bounds == null or bounds == _last_bounds
	_last_bounds = bounds
	if is_settled and bounds != _framed_bounds:
		_fit_framed_camera(bounds)

func _fit_framed_camera(bounds: AABB) -> void:
	_framed_bounds = bounds
	_fit_bounds(_framed_camera, bounds)
	# The next flush is a frame away, and this frame draws now.
	_framed_camera.force_update_transform()

func _place_camera(target: Node) -> void:
${
  camera
    ? `	var cam := Camera3D.new()
	add_child(cam)
	cam.fov = FOV
	cam.global_position = ${gdVec3(camera)}
	cam.look_at(${gdVec3(lookAt ?? [0, 0, 0])}, Vector3.UP)
	cam.make_current()`
    : `${
        sceneCamera
          ? `	var existing := _find_camera(target)
	if existing != null:
		# Claim the viewport explicitly. A scene can hold several Camera3Ds — the
		# town carries a PreviewCamera plus one inside every instanced vehicle —
		# and which of them ends up current otherwise depends on tree order and
		# on whatever the running game did, which is exactly the ambient state
		# this harness pauses away. Without this the capture silently framed a
		# different camera once physics stopped.
		existing.make_current()
${
  fovExplicit
    ? `		existing.fov = FOV
`
    : `		# Leave the authored fov alone — a Camera3D defaults to 75, and forcing
		# the editor's 70 would render neither what Godot shows through this
		# camera nor what the previewer shows when the user picks it.
`
}		return
`
          : ''
      }	var cam := Camera3D.new()
	add_child(cam)
	cam.fov = FOV
${
  frame
    ? '\t_frame_target(cam, target)'
    : `\t_look_from_editor_side(cam, Vector3.ZERO, ${EDITOR_CAMERA_DISTANCE})`
}
	cam.make_current()`
}

func _fit_bounds(cam: Camera3D, bounds: AABB) -> void:
	var distance := float(${EDITOR_CAMERA_DISTANCE})
	var span: float = maxf(maxf(bounds.size.x, bounds.size.y), bounds.size.z)
	# A point (an empty particle AABB, a lone Label3D) has no span to fit, and a
	# distance of 0 puts the camera inside it. frameSceneBounds.ts keeps the camera's own distance,
	# which is the editor distance on open.
	# The narrower half angle, as fitTangent in frameSceneBounds.ts: FOV is vertical (KEEP_HEIGHT).
	var view_size := get_viewport().get_visible_rect().size
	var fit_tangent := tan(deg_to_rad(FOV) / 2.0) * minf(1.0, view_size.x / view_size.y)
	if span > 0.0:
		distance = (span / 2.0 / fit_tangent) * ${FRAME_MARGIN}
	_look_from_editor_side(cam, bounds.get_center(), distance)

func _look_from_editor_side(cam: Camera3D, focus: Vector3, distance: float) -> void:
	cam.global_position = focus + ${gdVec3(EDITOR_CAMERA_DIRECTION)} * distance
	cam.look_at(focus, Vector3.UP)

func _find_camera(node: Node) -> Camera3D:
	if SCENE_CAMERA_PATH != "":
		# The previewer addresses nodes from the scene ROOT inclusive
		# ("TownScene/PreviewCamera"); from the root node itself that first
		# segment is the node we are already standing on, so try both spellings
		# rather than making the caller know which side it is talking to.
		var named := node.get_node_or_null(NodePath(SCENE_CAMERA_PATH)) as Camera3D
		if named == null:
			var slash := SCENE_CAMERA_PATH.find("/")
			if slash != -1:
				named = node.get_node_or_null(NodePath(SCENE_CAMERA_PATH.substr(slash + 1))) as Camera3D
		if named != null:
			return named
	if node is Camera3D:
		return node
	for child in node.get_children():
		var found := _find_camera(child)
		if found != null:
			return found
	return null

# Bounds over GEOMETRY, with everything else only as a fallback — the same rule
# frameSceneBounds.ts applies (meshes first, gizmos only when there are no
# meshes). It has to be the same rule, because the whole point of these bounds
# is to derive ONE camera both renderers use: Light3D and friends are
# VisualInstance3D too, so unioning every visual pulls the centre towards a
# light the previewer never framed on. A sun 5 units up moved the derived
# look-at by 3 units.
func _scene_bounds(node: Node) -> AABB:
	var geometry: Variant = _union(_visuals(node, true))
	if geometry != null:
		return geometry
	var any: Variant = _union(_visuals(node, false))
	if any != null:
		return any
	return AABB(Vector3(-1, -1, -1), Vector3(2, 2, 2))

# The running game resets the transform of each SoftBody3D in its first flush (soft_body_3d.cpp:285-297).
# Keyed by the body and its mesh, because the game builds a new mesh at the origin.
var _authored_soft_body_boxes := {}

func _keep_soft_body_boxes(target: Node) -> void:
	for visual in _visuals(target, true):
		if visual is SoftBody3D and not _is_reset(visual):
			_authored_soft_body_boxes[[visual, visual.mesh]] = visual.global_transform * visual.get_aabb()

func _is_reset(body: SoftBody3D) -> bool:
	return body.top_level and body.transform == Transform3D.IDENTITY

# A Label3D is a point here and in frameSceneBounds.ts, so no camera depends on when its text shapes.
func _framed_box(visual: VisualInstance3D) -> AABB:
	if visual is Label3D:
		return AABB(visual.global_position, Vector3.ZERO)
	var box := visual.global_transform * visual.get_aabb()
	return _authored_soft_body_boxes.get([visual, visual.mesh], box) if visual is SoftBody3D else box

func _union(visuals: Array) -> Variant:
	var bounds := AABB()
	var seeded := false
	for visual: VisualInstance3D in visuals:
		var world := _framed_box(visual)
		if seeded:
			bounds = bounds.merge(world)
		else:
			bounds = world
			seeded = true
	return bounds if seeded else null

func _visuals(node: Node, geometry_only: bool) -> Array:
	var found: Array = []
	if node is GeometryInstance3D or (not geometry_only and node is VisualInstance3D):
		found.append(node)
	for child in node.get_children():
		found.append_array(_visuals(child, geometry_only))
	return found
`;
}

const MAIN_SCENE = `[gd_scene load_steps=2 format=3]

[ext_resource type="Script" path="res://__ref_bootstrap.gd" id="1"]

[node name="ReferenceRoot" type="Node3D"]
script = ExtResource("1")
`;

/**
 * The render pass's argv, split out so a test can assert it without an engine. Without
 * `--fixed-fps` a node that catches up at first draw, which is not pause-gated, reads this host's
 * wall clock: `CPUParticles2D::_update_internal` then jumps a whole `1/fixed_fps` step on a slow
 * host, only sometimes, and the reference still renders.
 */
export function renderArgv(
  work,
  { renderingDriver = null, debugCollisions = false, gpuTimeFrames = 0, resizes = 0, hostCalls = [] } = {}
) {
  const waits = hostCalls.filter((call) => call.settle).length;
  const timedFrames = gpuTimeFrames > 0 ? GPU_TIME_WARMUP_FRAMES + gpuTimeFrames : 0;
  const argv = [
    // The script runner supplies the path of its own scratch project.
    ...(work === null ? [] : ['--path', work]),
    '--fixed-fps',
    String(REFERENCE_FIXED_FPS),
    '--quit-after',
    String(RENDER_QUIT_AFTER_FRAMES * (1 + resizes + waits) + timedFrames),
  ];
  if (debugCollisions) argv.push('--debug-collisions');
  if (timedFrames > 0) argv.push(...GPU_TIME_ARGV);
  // main.cpp:2582 aborts on a driver its method does not offer, so the driver alone would abort
  // under the default `forward_plus`.
  if (renderingDriver) {
    argv.push(
      '--rendering-driver',
      renderingDriver,
      '--rendering-method',
      RENDERING_DRIVERS[renderingDriver]
    );
  }
  return argv;
}

/** Seconds a single engine pass may run before the harness reaps it. */
export const ENGINE_TIMEOUT_S = 300;
/** Seconds between the group's SIGTERM and its SIGKILL. */
export const ENGINE_KILL_AFTER_S = 10;
/** `spawnSync`'s own timer, longer than the group killer's whole budget, so it is only a backstop. */
export const SPAWN_BACKSTOP_MS = (ENGINE_TIMEOUT_S + ENGINE_KILL_AFTER_S + 30) * 1000;

/**
 * The argv and environment for one engine pass, split out so a test can assert the reaping and
 * driver contracts without an engine, an X server or a 300-second wait.
 */
export function godotSpawnPlan(
  args,
  {
    display,
    screen = null,
    groupTimeout = true,
    firstServer = null,
    autoDisplay = false,
    onHostGpu = false,
    hasDisplay = false,
    orderedEmissions = false,
  },
  parentEnv = process.env
) {
  // Only the root-window arm and the game size the X screen, as a smaller one clips the window they capture.
  const screenArgs = screen ? ['-s', `-screen 0 ${screen.width}x${screen.height}x24`] : [];
  // With -a, two workers can pick the same display before either X server starts.
  const start = firstServer === null ? [] : ['-n', String(firstServer)];
  // Some Fedora releases advertise --auto-display but accept only its short spelling.
  const serverArgs = autoDisplay ? ['-d'] : [...start, '-a'];
  const xvfb = ['xvfb-run', ...serverArgs, ...screenArgs];
  // A GPU timing opens its window on the host's screen, where the GPU and its vsync live.
  const virtualDisplay = display && !(onHostGpu && hasDisplay);
  // Xvfb provides no audio device. Selecting Dummy avoids an ALSA error before Godot falls back to it.
  const engine = virtualDisplay ? [...xvfb, 'godot', '--audio-driver', 'Dummy', ...args] : ['godot', ...args];
  // `spawnSync` signals only the `xvfb-run` wrapper, and the orphaned `godot` and `Xvfb` render
  // on and hold the display lock. `timeout` signals the whole group (coreutils `timeout.c` calls
  // `setpgid` unless `--foreground`), and `-k` follows with SIGKILL.
  const argv = groupTimeout
    ? ['timeout', '-k', String(ENGINE_KILL_AFTER_S), String(ENGINE_TIMEOUT_S), ...engine]
    : engine;
  const env = onHostGpu ? { ...parentEnv } : { ...parentEnv, ...LAVAPIPE_LOADER_ENV };
  // Workgroups race to claim a sub-emission even with a fixed seed.
  if (display && !onHostGpu && orderedEmissions) env.LP_NUM_THREADS = '1';
  return {
    command: argv[0],
    argv: argv.slice(1),
    timeoutMs: SPAWN_BACKSTOP_MS,
    env,
  };
}

/** Two imports, one dependency check and two draws at the engine limit. */
export const RENDER_BUDGET_MS = 5 * (ENGINE_TIMEOUT_S + ENGINE_KILL_AFTER_S) * 1000;

/** Tells the limit of `timeout(1)` from a SIGKILL before it, which the system sends where memory runs out. */
export function earlyEnd({ status, signal }, elapsedMs) {
  // `timeout -k` kills its own group, so its SIGKILL comes as a signal. A shell reports its child's as 137.
  const gotSigkill = status === 137 || signal === 'SIGKILL';
  const timedOut = status === 124 || (gotSigkill && elapsedMs >= ENGINE_TIMEOUT_S * 1000);
  return { timedOut, wasKilled: gotSigkill && !timedOut };
}

/** Memoised so the probe costs one spawn per process, not one per pass. */
let groupTimeoutAvailable = null;
function hasGroupTimeout() {
  if (groupTimeoutAvailable === null) {
    groupTimeoutAvailable = spawnSync('timeout', ['--version'], { encoding: 'utf8' }).status === 0;
  }
  return groupTimeoutAvailable;
}

/** True when an engine pass ended without finishing: something killed it, or it never spawned. */
export function enginePassStalled(result) {
  return result.timedOut || result.wasKilled || result.error != null;
}

/**
 * Imports the project's assets, which a render resolves only as `.godot/imported` artefacts.
 * A stalled import leaves some of them missing, and the render would then save a picture of a
 * scene without them as the reference. One retry runs in a clean copy of the project, and a
 * second stall throws. A non-zero exit that is not a stall stays non-fatal: a scene with
 * nothing to import is an ordinary case.
 */
export async function importAssets({ run, restage }) {
  let result = run();
  if (enginePassStalled(result)) {
    await restage();
    result = run();
  }
  if (enginePassStalled(result)) {
    throw new Error(`The Godot import pass ${stallReason(result)} on two tries.\n${result.stderr}`);
  }
}

/** Renders once more where the engine hangs with no image: Godot 4.6.3 deadlocks now and then on lavapipe. */
export function renderPass({ run, hasImage }) {
  const first = run();
  if (!first.timedOut || hasImage()) return first;
  const output = `${first.stdout}\n${first.stderr}`;
  console.warn(`The Godot render ${stallReason(first)}, with no image. It runs once more.\n${output}`);
  return run();
}

/** Why a stalled pass ended. A spawn error is a missing binary or the backstop. */
function stallReason(result) {
  if (result.timedOut) return `did not finish within ${ENGINE_TIMEOUT_S}s and its process group was reaped`;
  if (result.wasKilled) return `got a SIGKILL before its limit of ${ENGINE_TIMEOUT_S}s`;
  return `failed: ${result.error.message}`;
}

/** Run one engine pass with the reference harness's display, driver and timeout handling. */
export function runGodot(args, { display, screen = null, onHostGpu = false, orderedEmissions = false }) {
  const hasDisplay = hasHostDisplay(process.env, process.platform);
  const plan = godotSpawnPlan(args, {
    display,
    screen,
    groupTimeout: hasGroupTimeout(),
    onHostGpu,
    orderedEmissions,
    hasDisplay,
    autoDisplay: display && !(onHostGpu && hasDisplay) && xvfbSupportsAutoDisplay(),
  });
  const startedAt = performance.now();
  const result = spawnSync(plan.command, plan.argv, {
    encoding: 'utf8',
    timeout: plan.timeoutMs,
    env: plan.env,
  });
  // `error` carries a spawn failure: ENOENT for a missing godot or xvfb-run, or the backstop.
  return {
    status: result.status,
    error: result.error ?? null,
    ...earlyEnd(result, performance.now() - startedAt),
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  };
}

/**
 * Renders `scene` to `out`. Mirrors the project into a scratch directory rather
 * than rendering in place: Godot writes `.godot/` caches and `*.import`
 * sidecars next to whatever it opens, and the repo is not a Godot project.
 */
export async function renderReference({
  scene,
  out,
  width: askedWidth = null,
  height: askedHeight = null,
  priorSizes = null,
  previews = true,
  camera = null,
  lookAt = null,
  frame = false,
  sceneCamera = false,
  sceneCameraPath = null,
  mode = 'auto',
  boundsOut = null,
  fov = EDITOR_FOV,
  fovExplicit = false,
  particles = PARTICLES_PROCESS_DEFAULT,
  shaderTime,
  renderingDriver = null,
  debugCollisions = false,
  hostCalls = [],
  keepWork = false,
  gpuTimeFrames = 0,
  captureDir = null,
  captureNodes = [],
  restore = null,
}) {
  validateShaderTime({ shaderTime, particles, gpuTimeFrames, previews });
  const scenePath = resolve(scene);
  if (!existsSync(scenePath)) throw new Error(`No such scene: ${scenePath}`);
  if (!RENDER_MODES.includes(mode)) {
    throw new Error(`mode must be one of ${RENDER_MODES.join('|')}, got "${mode}"`);
  }
  if (renderingDriver !== null && !DRIVER_NAMES.includes(renderingDriver)) {
    throw new Error(`renderingDriver must be one of ${DRIVER_NAMES.join('|')}, got "${renderingDriver}"`);
  }
  const { width, height } = frameSizeOf({ width: askedWidth, height: askedHeight });
  if (priorSizes) {
    if (mode !== '3d') throw new Error('a live resize needs a 3D view');
    for (const size of [...priorSizes, { width, height }]) {
      if (![size.width, size.height].every((n) => Number.isSafeInteger(n) && n > 0)) {
        throw new Error('a live resize needs positive integer dimensions');
      }
    }
  }
  if (mode === IN_GAME_MODE) {
    const options = {
      width: askedWidth,
      height: askedHeight,
      previews,
      camera,
      lookAt,
      frame,
      sceneCamera,
      boundsOut,
      fovExplicit,
    };
    refuseIgnoredByInGame(
      new Set(IN_GAME_IGNORED.filter(([, , isSet]) => isSet(options)).map(([flag]) => flag))
    );
  }

  const root = resolveProjectRoot(scenePath);
  const view = { camera, lookAt, frame, sceneCamera, sceneCameraPath, fov, fovExplicit };
  const captureOptions = {
    captureDir,
    captureNodes,
    out,
    mode,
    previews,
    renderingDriver,
    gpuTimeFrames,
    priorSizes,
  };
  validateCaptureOptions(captureOptions);
  if (restore && (!captureDir || hostCalls.length))
    throw new Error('Restoring a view requires a fresh capture without host operations');
  const work = await mkdtemp(join(tmpdir(), 'godot-ref-'));
  try {
    const viewCapture =
      captureDir &&
      (await prepareCapture({
        work,
        root,
        scenePath,
        out,
        captureDir,
        captureNodes,
        restore,
        settings: { width, height, view, hostCalls, particles, shaderTime, debugCollisions, renderingDriver },
      }));
    return await renderInto(work, {
      root,
      scenePath,
      out,
      viewCapture,
      priorSizes,
      width,
      height,
      askedSize: { width: askedWidth, height: askedHeight },
      previews,
      camera,
      lookAt,
      frame,
      sceneCamera,
      sceneCameraPath,
      mode,
      boundsOut,
      fov,
      fovExplicit,
      particles,
      shaderTime,
      renderingDriver,
      debugCollisions,
      hostCalls,
      gpuTimeFrames,
    });
  } finally {
    // Each run copies the whole res:// root, which on a tmpfs /tmp stays in RAM.
    if (!keepWork) await rm(work, { recursive: true, force: true });
  }
}

async function renderInto(
  work,
  {
    root,
    scenePath,
    out,
    viewCapture,
    priorSizes,
    width,
    height,
    askedSize,
    previews,
    camera,
    lookAt,
    frame,
    sceneCamera,
    sceneCameraPath,
    mode,
    boundsOut,
    fov,
    fovExplicit,
    particles,
    shaderTime,
    renderingDriver,
    debugCollisions,
    hostCalls,
    gpuTimeFrames,
  }
) {
  // Inside the scratch project, not beside the image: the mode and the drift report are read once,
  // not kept.
  const modeOut = join(work, '__ref_mode.txt');
  const driftOut = join(work, '__ref_root_only.json');
  const rendererOut = join(work, '__ref_renderer.json');
  const gpuTimeOut = join(work, '__ref_gpu_time.json');
  const onHostGpu = gpuTimeFrames > 0;
  const rootWindow = mode === ROOT_WINDOW_MODE;
  const inGame = mode === IN_GAME_MODE;

  // main.cpp:2056
  const writes = await (previews && !inGame ? projectWrites(root) : gameWrites(root));
  const { viewportSize: layout2DSize, windowSize, renderingMethod } = await frameSettings(writes);
  const requestedMethod = requestedRenderingMethod(renderingMethod, renderingDriver);
  const untimed = onHostGpu && untimedMethodMessage(requestedMethod);
  if (untimed) throw new Error(untimed);
  if (viewCapture && requestedMethod !== 'forward_plus')
    throw new Error('--capture-dir requires Forward+ on Vulkan');
  const canvas2DSize = canvas2DSizeFor({ onHostGpu, rootWindow, inGame, askedSize, layout: layout2DSize });
  const unrootable = onHostGpu && rootWindow && rootWindowTimedSizeMessage(canvas2DSize, layout2DSize);
  if (unrootable) throw new Error(unrootable);
  const resPath = `res://${relative(root, scenePath).split(sep).join('/')}`;
  const writeDrawingScript = () =>
    writeFile(
      join(work, '__ref_bootstrap.gd'),
      bootstrapScript({
        scenePath: resPath,
        viewCapture,
        resizeTo: priorSizes?.length ? [...priorSizes.slice(1), { width, height }] : [],
        previews,
        camera,
        lookAt,
        frame,
        sceneCamera,
        sceneCameraPath,
        mode,
        fovExplicit,
        out: resolve(out),
        boundsOut: boundsOut ? resolve(boundsOut) : null,
        modeOut,
        driftOut,
        rendererOut,
        fov,
        particles,
        shaderTime,
        canvas2DSize,
        layout2DSize,
        hostCalls,
        gpuTimeFrames,
        gpuTimeOut,
      })
    );

  const stage = async () => {
    await rm(work, { recursive: true, force: true });
    await cp(root, work, { recursive: true, dereference: true });
    if (viewCapture) await viewCapture.recordInputs(work);
    await writeFile(
      join(work, 'project.godot'),
      projectConfig(writes, {
        ...projectSize({ rootWindow, inGame, onHostGpu, width, height, canvas2DSize }),
        pinShaderTime: gpuTimeFrames === 0 && shaderTime === undefined,
        ...(priorSizes && {
          ...frameSizeOf(priorSizes[0] ?? { width, height }),
          pinWindowToViewport: true,
          unstretched: true,
        }),
        // main.cpp:4397
        runScripts: !previews && !inGame,
      })
    );

    if (onHostGpu) await writeDrawingScript();
    else await stageParticleProbe(work);
    await writeFile(join(work, '__ref_main.tscn'), MAIN_SCENE);
  };
  await stage();

  // Success means the file exists afterwards, and the default `out` path is reused, so a stale
  // image would pass for this run's result when Godot crashes or times out.
  await rm(resolve(out), { force: true });
  if (boundsOut) await rm(resolve(boundsOut), { force: true });

  await importAssets({
    run: () => runGodot(['--headless', '--path', work, '--import'], { display: false }),
    restage: stage,
  });

  const orderedEmissions =
    !onHostGpu && needsOrderedEmissions(runGodot, work, resPath, { hostCalls, previews, inGame, writes });
  if (!onHostGpu) await writeDrawingScript();
  const resizes = priorSizes?.length ?? 0;
  const hasImage = () => existsSync(resolve(out));
  const args = renderArgv(work, {
    renderingDriver,
    debugCollisions,
    gpuTimeFrames,
    resizes,
    hostCalls,
  });
  const render = renderPass({
    run: () =>
      runGodot(args, {
        display: true,
        onHostGpu,
        orderedEmissions,
        screen: rootWindow ? canvas2DSize : inGame ? windowSize : null,
      }),
    hasImage,
  });
  if (!hasImage()) {
    // A bare "produced no image" with an empty stderr would hide the spawn error, and an expiry's
    // exit code would read as a crash.
    const why = enginePassStalled(render) ? `\nThe engine ${stallReason(render)}.` : '';
    throw new Error(
      `Godot produced no image for ${basename(scenePath)} (exit ${render.status}).${why}\n${render.stdout}\n${render.stderr}`
    );
  }
  const rendered = existsSync(modeOut) ? (await readFile(modeOut, 'utf8')).trim() : null;

  // A refusal deletes the image Godot has already written, since the reused default out path
  // would keep a picture the harness does not vouch for.
  const refuse = async (message, marks = {}) => {
    await rm(resolve(out), { force: true });
    throw Object.assign(new Error(message), marks);
  };

  if (rootWindow) {
    // A window manager, a small screen or an undropped project setting can hand back a different
    // rect, and a picture at the wrong size is a wrong measurement that looks like an answer.
    const png = PNG.sync.read(await readFile(resolve(out)));
    if (png.width !== canvas2DSize.width || png.height !== canvas2DSize.height) {
      await refuse(
        `--mode ${ROOT_WINDOW_MODE} captured a ${png.width}x${png.height} window, but the ` +
          `project viewport is ${canvas2DSize.width}x${canvas2DSize.height}. The two 2D arms ` +
          'must draw the same rectangle for a probe coordinate to mean the same thing in each.'
      );
    }
  }

  const rendererReport = existsSync(rendererOut) ? JSON.parse(await readFile(rendererOut, 'utf8')) : null;
  const fallback = renderingMethodFallbackMessage(requestedMethod, rendererReport);
  if (fallback) await refuse(fallback, { renderingMethodFallback: true });
  // A timed run measures the host GPU, so any device passes.
  const device = onHostGpu ? null : renderingDeviceMessage(rendererReport);
  if (device) await refuse(device);

  const drift = existsSync(driftOut)
    ? rootOnlyDriftMessage(JSON.parse(await readFile(driftOut, 'utf8')))
    : null;
  // Marked, so a caller that follows the message to `--mode 2d-root` need not match on its prose.
  if (drift) await refuse(drift, { rootOnlyDrift: true });

  // Both streams: `xvfb-run` hands the engine's `printerr` on through its stdout.
  const warnings = harnessWarnings(`${render.stdout}\n${render.stderr}`);
  const stall = enginePassStalled(render) ? stallReason(render) : null;
  if (onHostGpu && !existsSync(gpuTimeOut)) await refuse(missingGpuTimeMessage(rendered, stall));
  const gpuTime = onHostGpu ? await parsedGpuTime(gpuTimeOut, { refuse, stall }) : null;
  const resized =
    gpuTime && gpuTimeSizeMessage(gpuTime.device.size, timedSize(rendered, { width, height, canvas2DSize }));
  if (resized) await refuse(resized);
  if (viewCapture) {
    try {
      if (render.status !== 0) throw new Error(`Forward+ capture failed\n${render.stdout}\n${render.stderr}`);
      await viewCapture.save(rendererReport, rendered);
    } catch (error) {
      await refuse(error.message);
    }
  }
  return { workDir: work, out: resolve(out), mode: rendered, warnings, gpuTime, renderer: rendererReport };
}

/** A recording that does not parse is refused, naming a stall, which can leave it half-written. */
export async function parsedGpuTime(gpuTimeOut, { refuse, stall }) {
  try {
    return parseGpuTime(await readFile(gpuTimeOut, 'utf8'));
  } catch (error) {
    const why = stall ? `. The engine ${stall}` : '';
    return refuse(`--gpu-time could not read the recording ${gpuTimeOut}: ${error.message}${why}`);
  }
}

/** The refusal for a rendering method with no RenderingDevice to time, or null. */
export function untimedMethodMessage(method) {
  return method === 'gl_compatibility'
    ? '--gpu-time cannot time the gl_compatibility method: it has no RenderingDevice.'
    : null;
}

/** Null `width` or `height`: not asked, so the frame our own 3D capture produces. */
export function frameSizeOf({ width, height }) {
  return { width: width ?? DEFAULT_WIDTH, height: height ?? DEFAULT_HEIGHT };
}

/** The rect a 2D arm draws: the previewer's 2D stage, which `clip_rect` culls against, or a game's window. */
export function canvas2DSizeFor({ onHostGpu, rootWindow, inGame, askedSize, layout }) {
  const stage = canvas2DCanvasFor(layout);
  if (onHostGpu) return { width: askedSize.width ?? stage.width, height: askedSize.height ?? stage.height };
  return rootWindow || inGame ? layout : stage;
}

/** Null when the root-window arm can draw the timed rect: only a SubViewport takes `size_2d_override`. */
export function rootWindowTimedSizeMessage(canvas2DSize, layout2DSize) {
  if (canvas2DSize.width === layout2DSize.width && canvas2DSize.height === layout2DSize.height) return null;
  return (
    `--gpu-time cannot time --mode ${ROOT_WINDOW_MODE} at ${canvas2DSize.width} x ${canvas2DSize.height}: ` +
    'the root window lays the scene out against its own size, not the project viewport of ' +
    `${layout2DSize.width} x ${layout2DSize.height}. Pass --width ${layout2DSize.width} ` +
    `--height ${layout2DSize.height}, or time --mode 2d.`
  );
}

/** The size a timed render draws: the 2D arms' rect, or the window for a 3D render. */
export function timedSize(rendered, { width, height, canvas2DSize }) {
  return rendered === '2d' ? canvas2DSize : { width, height };
}

/** Null `rendered`: no mode file. A `stall`, why the render pass ended early, outranks the mode. */
export function missingGpuTimeMessage(rendered, stall = null) {
  if (stall) return `--gpu-time expected a recording, but the engine ${stall}`;
  if (rendered === null) return '--gpu-time expected a recording, but Godot wrote no render mode';
  return (
    '--gpu-time expected a recording, but Godot quit before it ended. ' +
    'A window that is hidden, minimised or on another workspace draws no frames.'
  );
}

/** The refusal for a window the screen resized, or null: the time is for the size Godot drew. */
export function gpuTimeSizeMessage([drawnWidth, drawnHeight], { width, height }) {
  if (drawnWidth === width && drawnHeight === height) return null;
  return (
    `--gpu-time asked for ${width} x ${height}, but Godot drew ${drawnWidth} x ${drawnHeight}. ` +
    'The window may not fit the screen.'
  );
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.scene) {
    console.error('usage: pnpm ref:godot <scene.tscn> [--out png] [--camera x,y,z]');
    console.error('       [--report file.json]  (capture options, viewport counters and any GPU timing)');
    console.error(
      '       [--capture-dir dir] [--capture-node path]  (settled Forward+ view, repeat for each Node3D)'
    );
    console.error(
      '       [--look-at x,y,z] [--probe x,y] [--patch n] [--no-previews] [--width n] [--height n]'
    );
    console.error(
      '       [--debug-collisions]  (a 2D joint draws its marker, and a collision shape its outline)'
    );
    console.error(
      `       [--mode ${RENDER_MODES.join('|')}]  (2d renders the project viewport, ` +
        `${CANVAS_2D_CAPTURE.width}x${CANVAS_2D_CAPTURE.height}; --width/--height size the 3D frame)`
    );
    console.error(
      `       [--mode ${ROOT_WINDOW_MODE}]  (same rectangle, rendered AS the root window, for the ` +
        'viewport settings Godot applies to the root and to nothing else)'
    );
    console.error(
      `       [--mode ${IN_GAME_MODE}]  (the scene as the game starts it: the project's window, ` +
        "environment and clear colour, the scene's own cameras, every script and autoload removed; " +
        'takes none of --scene-camera, --no-previews, --camera, --look-at, --frame, --fov, ' +
        '--emit-bounds, --width, --height)'
    );
    console.error('       [--settle]  (wait for a rendered scene here, before the next edit)');
    console.error(
      '       [--time seconds]  (hold shader TIME without --particles, --no-previews or --gpu-time)'
    );
    console.error(
      '       [--set path:property=text]  (before the capture, get_node(path).set(property, ' +
        'str_to_var(text)) from the scene root; repeatable)'
    );
    console.error(
      '       [--call path:method=text;text]  (before the capture, get_node(path).callv(method, ' +
        'each str_to_var(text)) from the scene root; repeatable, in order with --set)'
    );
    console.error(
      `       [--gpu-time [frames]]  (after the capture, Godot's GPU time for the frame and each ` +
        `pass over ${GPU_TIME_DEFAULT_FRAMES} frames, on the host GPU and screen; a 2D render draws ` +
        `the 2D canvas around the project viewport, ${CANVAS_2D_CANVAS.width}x${CANVAS_2D_CANVAS.height} at the ` +
        'default, unless --width or --height says, the 2D canvas ' +
        'of pnpm ref:ours --2d --gpu-time, and lays the scene out against the project viewport)'
    );
    console.error(
      '       [--particles seconds|settle]  (advances every particle emitter that much ' +
        "FURTHER through Godot's own settle loop, on top of any authored preprocess; settle: " +
        'to the pose the previewer draws)'
    );
    process.exit(2);
  }

  const out = args.out ?? defaultOutPath(args);
  await mkdir(dirname(out), { recursive: true });
  const boundsOut = args.emitBounds ? out.replace(/\.png$/, '.bounds.json') : null;
  const { report, ...capture } = args;
  const {
    out: written,
    mode,
    warnings,
    gpuTime,
    renderer,
  } = await renderReference({ ...capture, out, boundsOut });
  if (report) {
    if (!renderer?.viewport) throw new Error('--report needs the captured viewport counters');
    const result = { capture, image: written, mode, warnings, renderer, gpuTime };
    await mkdir(dirname(resolve(report)), { recursive: true });
    await writeFile(resolve(report), JSON.stringify(result, null, 2) + '\n');
  }
  for (const warning of warnings) console.warn(warning);
  console.log(`Rendered ${written}${mode ? ` (${mode})` : ''}`);
  if (args.captureDir) console.log(`Captured Forward+ view in ${resolve(args.captureDir)}`);
  if (gpuTime) console.log(formatGpuTime(gpuTime));
  if (boundsOut && existsSync(boundsOut)) console.log(`Bounds ${boundsOut}`);

  if (args.probes.length > 0) {
    const buffer = await readFile(written);
    for (const { x, y, rgb } of probePixels(buffer, args.probes, { patch: args.patch })) {
      console.log(`  probe ${x},${y} → rgb(${rgb.join(', ')})`);
    }
  }
}

/** A timed run draws on the host GPU, so its picture never takes the lavapipe reference's path. */
export function defaultOutPath({ scene, gpuTimeFrames }) {
  const name = basename(scene, '.tscn');
  return join(import.meta.dirname, 'output', gpuTimeFrames > 0 ? `${name}.host-gpu.png` : `${name}.png`);
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
