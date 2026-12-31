/**
 * Tests the setup that decides what the Godot reference harness asks the engine to draw, without
 * starting the engine. `run.engine.test.mjs` checks the picture. ADR-0025 rests on two decisions
 * here: the harness injects the editor-only preview sun and environment, and the generated project
 * carries no `default_environment`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { degToRad } from '../../packages/textscene-core/src/godot/math/math.ts';
import { DEFAULT_PREVIEW_SEED } from '../../packages/textscene-core/src/nodes/shared/cpuparticles/process.ts';
import { parseSettingsFile } from '../../packages/textscene-core/src/parser/projectSettingsParser.ts';
import { REPO_ROOT } from '../repoRoot.mjs';
import { LAVAPIPE_LOADER_ENV } from './lavapipe.mjs';
import { GPU_TIME_DEFAULT_FRAMES, GPU_TIME_WARMUP_FRAMES } from './gpuTime.mjs';
import {
  CANVAS_2D_CAPTURE,
  CANVAS_CAPTURE,
  FIT_ON_OPEN_2D_STORAGE_KEY,
  SETTLE_INITIAL_MS,
  SHELL_CHROME,
} from '../visual/preview/appContract.mjs';
import {
  bootstrapScript,
  defaultOutPath,
  EDITOR_CAMERA_DIRECTION,
  EDITOR_CAMERA_DISTANCE,
  EDITOR_FOV,
  earlyEnd,
  enginePassStalled,
  ENGINE_KILL_AFTER_S,
  ENGINE_TIMEOUT_S,
  FOG_HISTORY_MAX_CYCLES,
  FOG_JITTER_CYCLE_FRAMES,
  FRAME_MARGIN,
  godotSpawnPlan,
  gpuTimeSizeMessage,
  canvas2DSizeFor,
  frameSizeOf,
  gpuTimeFramesAt,
  rootWindowTimedSizeMessage,
  timedSize,
  importAssets,
  missingGpuTimeMessage,
  PARTICLES_PROCESS_DEFAULT,
  PARTICLES_SETTLE,
  parseArgs,
  REFERENCE_FIXED_FPS,
  RENDER_QUIET_FRAMES,
  RENDER_QUIET_MSEC,
  RENDER_WAIT_MAX_FRAMES,
  NEVER_SETTLES_CAPTURE_FRAME,
  CONVERGENCE_FRAMES,
  renderArgv,
  renderPass,
  renderingDeviceMessage,
  renderingMethodFallbackMessage,
  requestedRenderingMethod,
  SPAWN_BACKSTOP_MS,
  projectConfig,
  probePixels,
  ROOT_ONLY_VIEWPORT_PROPERTIES,
  rootOnlyDriftMessage,
  harnessWarnings,
  parseCall,
  parseSet,
  renderReference,
} from './run.mjs';
import { resolveProjectRoot } from './projectRoot.mjs';

/** The generated bootstrap, with only the field under test spelled out. */
function bootstrap(overrides = {}) {
  return bootstrapScript({
    scenePath: 'res://x.tscn',
    previews: true,
    camera: null,
    lookAt: null,
    frame: false,
    sceneCamera: false,
    sceneCameraPath: null,
    mode: 'auto',
    out: '/tmp/o.png',
    boundsOut: null,
    modeOut: '/tmp/m.txt',
    driftOut: '/tmp/d.json',
    fov: 70,
    fovExplicit: false,
    canvas2DSize: { width: 640, height: 360 },
    ...overrides,
  });
}

/** What a `project.godot` of the text `ini` writes. */
const writesOf = (ini) => parseSettingsFile(ini).writes;

/**
 * The harness runs under plain node, so it copies the previewer's editor-camera constants by
 * hand. Only this test pins the copies together: a one-sided edit makes `ref:godot` and `ref:ours`
 * frame different pictures while both appear to work, such as fov 75 against fov 70.
 */
describe('editor-camera constants mirror the previewer', () => {
  it('matches godotEditorCamera.ts', async () => {
    const { editorCameraDirection, editorCameraPosition, EDITOR_CAMERA_FOV } =
      await import('../../packages/textscene-core/src/r3f/editorView/godotEditorCamera.ts');
    const core = editorCameraDirection();
    expect(EDITOR_CAMERA_DIRECTION[0]).toBeCloseTo(core.x, 6);
    expect(EDITOR_CAMERA_DIRECTION[1]).toBeCloseTo(core.y, 6);
    expect(EDITOR_CAMERA_DIRECTION[2]).toBeCloseTo(core.z, 6);
    const position = editorCameraPosition();
    EDITOR_CAMERA_DIRECTION.forEach((component, axis) => {
      expect(position[axis]).toBeCloseTo(component * EDITOR_CAMERA_DISTANCE, 6);
    });
    expect(EDITOR_FOV).toBe(EDITOR_CAMERA_FOV);
  });

  it('matches frameSceneBounds.ts’s framing margin', async () => {
    const THREE = await import('three');
    const { frameSceneBounds } =
      await import('../../packages/textscene-core/src/r3f/editorView/frameSceneBounds.ts');
    const scene = new THREE.Scene();
    scene.add(new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2)));
    const camera = new THREE.PerspectiveCamera(EDITOR_FOV);

    frameSceneBounds(scene, camera, null);

    const fitDistance = 1 / Math.tan(degToRad(EDITOR_FOV / 2));
    expect(camera.position.length()).toBeCloseTo(fitDistance * FRAME_MARGIN, 6);
  });

  /**
   * The 2D pair agrees on a rectangle instead of a camera: Godot's SubViewport and the
   * previewer's stage at zoom 1 have the same size. A Control's anchors resolve against the
   * frame, so a one-sided edit moves the content and the two images cannot be compared.
   */
  it('matches the default project viewport and the previewer’s fit preference', async () => {
    const { PROJECT_DEFAULT_VIEWPORT_WIDTH, PROJECT_DEFAULT_VIEWPORT_HEIGHT } =
      await import('../../packages/textscene-core/src/godot/project/project.ts');
    const { FIT_ON_OPEN_2D_STORAGE_KEY: previewerKey } =
      await import('../../packages/textscene-previewer/src/ViewportMode/ViewportModeContext.tsx');
    expect(CANVAS_2D_CAPTURE.width).toBe(PROJECT_DEFAULT_VIEWPORT_WIDTH);
    expect(CANVAS_2D_CAPTURE.height).toBe(PROJECT_DEFAULT_VIEWPORT_HEIGHT);
    expect(FIT_ON_OPEN_2D_STORAGE_KEY).toBe(previewerKey);
  });

  it('gives a 2D capture room for the frame at zoom 1', () => {
    // The stage is the browser viewport minus the shell's dock and top bar. A frame that does not
    // fit is clipped, and the capture picks up the shell's chrome at the edges.
    expect(CANVAS_2D_CAPTURE.viewport.width - SHELL_CHROME.width).toBeGreaterThanOrEqual(
      CANVAS_2D_CAPTURE.width
    );
    expect(CANVAS_2D_CAPTURE.viewport.height - SHELL_CHROME.height).toBeGreaterThanOrEqual(
      CANVAS_2D_CAPTURE.height
    );
  });
});

describe('projectConfig — an autoload is a script too', () => {
  const withAutoloads = [
    '[application]',
    'config/name="Tool"',
    '',
    '[autoload]',
    'ThemeManager="*res://common/autoloads/theme_manager.gd"',
    'WindowManager="*res://common/autoloads/window_manager.gd"',
    '',
    '[rendering]',
    'anti_aliasing/quality/msaa_3d=2',
  ].join('\n');

  /**
   * An autoload runs before the scene exists, so stripping the scene's scripts misses it.
   * protongraph's `ThemeManager._ready` assigns `get_tree().get_root().theme`, which themes
   * every widget while the scene file names no theme.
   */
  it('drops the autoloads when the scene is rendered as the editor shows it', () => {
    const ini = projectConfig(writesOf(withAutoloads), { width: 400, height: 300, runScripts: false });
    expect(ini).not.toMatch(/theme_manager\.gd/);
    expect(ini).not.toMatch(/WindowManager/);
    // Everything else the project set still travels.
    expect(ini).toMatch(/anti_aliasing\/quality\/msaa_3d=2/);
    expect(ini).toMatch(/config\/name="Tool"/);
  });

  it('drops those that load before the others, which a section of their own holds', () => {
    const source = '[autoload_prepend]\nFirst="*res://first.gd"\n[application]\nconfig/name="Tool"';
    const ini = projectConfig(writesOf(source), { width: 400, height: 300, runScripts: false });
    expect(ini).not.toMatch(/first\.gd/);
    expect(ini).toMatch(/config\/name="Tool"/);
  });

  it('keeps them for a runtime render, which is a running game', () => {
    const ini = projectConfig(writesOf(withAutoloads), { width: 400, height: 300, runScripts: true });
    expect(ini).toMatch(/theme_manager\.gd/);
  });
});

describe('shader TIME in the reference project', () => {
  const setting = 'rendering/limits/time/time_rollover_secs';

  it('distinguishes a requested instant, including zero, from the default capture', () => {
    expect(parseArgs(['s.tscn']).shaderTime).toBeUndefined();
    expect(parseArgs(['s.tscn', '--time', '0']).shaderTime).toBe(0);
    expect(parseArgs(['s.tscn', '--mode', 'in-game', '--time', '3.2']).shaderTime).toBe(3.2);
  });

  it.each(['-1', 'NaN', 'Infinity', '', undefined])('rejects invalid seconds: %s', (time) => {
    expect(() => parseArgs(['s.tscn', '--time', time])).toThrow(/--time needs/);
  });

  it.each(['0', '1', 'settle'])('rejects a separate particle step of %s', (particles) => {
    expect(() => parseArgs(['--particles', particles, '--time', '0', 's.tscn'])).toThrow(
      /--time.*--particles/
    );
  });

  it('rejects a pinned instant while measuring frames with the clock running', () => {
    expect(() => parseArgs(['s.tscn', '--time', '2', '--gpu-time'])).toThrow(/--time.*--gpu-time/);
  });

  it('rejects a pinned instant in an unpaused runtime', () => {
    expect(() => parseArgs(['s.tscn', '--no-previews', '--time', '2'])).toThrow(/--time.*--no-previews/);
  });

  it('rejects seconds that overflow the scene frame step', () => {
    expect(() => parseArgs(['s.tscn', '--time', '1e308'])).toThrow(/--time.*single-precision/);
  });

  it.each([
    { particles: 1 },
    { particles: 'settle' },
    { previews: false },
    { gpuTimeFrames: 5 },
    { shaderTime: -1 },
    { shaderTime: 1e308 },
  ])('refuses an invalid reference time before staging the project: %j', async (options) => {
    await expect(renderReference({ scene: 'unused.tscn', shaderTime: 0, ...options })).rejects.toThrow(
      /--time/
    );
  });

  it('steps the empty renderer before loading the scene and keeps the project rollover', () => {
    const gd = bootstrap({ shaderTime: 3.2 });
    expect(gd).not.toContain(setting);
    expect(gd).toContain(
      'func _ready() -> void:\n\tEngine.time_scale = 0.0\n\tRenderingServer.force_draw(false, '
    );
    expect(gd.match(/RenderingServer\.force_draw\(/g)).toHaveLength(1);
    expect(gd.indexOf('RenderingServer.force_draw')).toBeLessThan(gd.indexOf('load(SCENE_PATH)'));
    expect(gd).toContain('const FOG_FRAME_NUMBER_LEAD := 3');
    expect(bootstrap()).toContain('const FOG_FRAME_NUMBER_LEAD := 2');
    expect(bootstrap({ shaderTime: 0 })).not.toContain(setting);
  });

  it.each([0.014, 10000000000000042, 10000000000000044])(
    'passes the exact time %s to the renderer in one step',
    (shaderTime) => {
      const seconds = /force_draw\(false, PackedByteArray\((\[.*\])\)\.decode_double\(0\)\)/.exec(
        bootstrap({ shaderTime })
      );
      expect(Buffer.from(JSON.parse(seconds[1])).readDoubleLE()).toBe(shaderTime);
    }
  );

  it('uses a positive rollover whose remainder is zero at shader precision before loading the scene', () => {
    const script = bootstrap();
    const write = /ProjectSettings\.set_setting\(\s*"([^"]+)"\s*,\s*([\de.-]+)\s*\)/gi;
    const pin = [...script.matchAll(write)].find(([, key]) => key === setting);
    expect(pin).toBeDefined();
    expect(pin.index).toBeLessThan(script.indexOf('load(SCENE_PATH)'));
    const rollover = Number(pin[2]);
    expect(rollover).toBeGreaterThan(0);
    expect(Math.fround(rollover)).toBe(0);
  });

  it('leaves the clock to the project when timing the GPU', () => {
    expect(bootstrap({ gpuTimeFrames: 1 })).not.toContain(setting);
  });

  it('leaves project and feature overrides in animated captures unless a still pins the clock', () => {
    const configured = writesOf(`${setting}=42\n${setting}.desktop=30\n${setting}.mobile.web=20`);
    const settingsFor = (options) =>
      writesOf(projectConfig(configured, { width: 100, height: 100, ...options })).filter(([name]) =>
        name.startsWith(setting)
      );
    expect(settingsFor()).toEqual(configured);
    expect(settingsFor({ pinShaderTime: false })).toEqual(configured);
    expect(settingsFor({ pinShaderTime: true })).toEqual([]);
  });
});

describe('bootstrapScript — the random generator is seeded', () => {
  /**
   * A GPUParticles3D without `use_fixed_seed` draws its seed from `Math::rand()` on entering the
   * tree (`gpu_particles_3d.cpp:438-439`), which Godot seeds from the clock. Two runs of one scene
   * then drew a different burst, 18% of the picture apart.
   */
  it('seeds the global generator before the scene loads', () => {
    const gd = bootstrap({ previews: true });
    expect(gd).toMatch(/\n\tseed\(\d+\)\n/);
    expect(gd.indexOf('\tseed(')).toBeLessThan(gd.indexOf('load(SCENE_PATH)'));
  });
});

describe('renderReference live resize', () => {
  const scene = join(REPO_ROOT, 'scenes/fixtures/unit-plane-mesh.tscn');
  const out = '/tmp/never.png';
  const priorSizes = [{ width: 800, height: 600 }];

  it('lets both views pass the shadow atlas reallocation interval before a resize', () => {
    expect(SETTLE_INITIAL_MS).toBeGreaterThan(500);
    expect(RENDER_QUIET_MSEC).toBeGreaterThan(500);
    const script = bootstrap({ resizeTo: priorSizes });
    expect(script).toContain('for size in RESIZES:\n\t\tawait _converge(get_viewport())');
    expect(script).toContain('_capture_frame = Engine.get_process_frames() + NEVER_SETTLES_CAPTURE_FRAME');
    expect(script).toContain('Time.get_ticks_msec() - quiet_since >= RENDER_QUIET_MSEC');
  });

  it('budgets the full frame limit for each stage of a round trip', () => {
    const argv = renderArgv('/tmp/test', { resizes: 2 });
    expect(Number(argv[argv.indexOf('--quit-after') + 1])).toBeGreaterThan(3 * NEVER_SETTLES_CAPTURE_FRAME);
  });

  it('rejects the resize for a 2D canvas', async () => {
    await expect(renderReference({ scene, out, mode: '2d', priorSizes })).rejects.toThrow(/3D view/);
  });

  it('checks the opening, intermediate and final sizes', async () => {
    const render = (options) => renderReference({ scene, out, mode: '3d', priorSizes, ...options });
    await expect(render({ width: 0 })).rejects.toThrow(/positive integer/);
    await expect(render({ priorSizes: [{ height: 1 }] })).rejects.toThrow(/positive integer/);
    await expect(render({ priorSizes: [...priorSizes, { width: 1, height: '5' }] })).rejects.toThrow(
      /positive integer/
    );
  });
});

describe('bootstrapScript — the 2D capture embeds a Window', () => {
  /**
   * A Window embeds in the nearest viewport that embeds subwindows (`window.cpp:1400-1420`). A
   * SubViewport does not by default, so without the flag a Window draws in the root window,
   * outside the capture.
   */
  it('lets the capture viewport embed subwindows before the scene enters it', () => {
    const gd = bootstrap({ previews: true });
    const render2d = gd.slice(gd.indexOf('func _render_2d('));
    expect(render2d).toMatch(/\n\tvp\.gui_embed_subwindows = true\n/);
    expect(render2d.indexOf('gui_embed_subwindows')).toBeLessThan(render2d.indexOf('vp.add_child(target)'));
  });
});

describe("bootstrapScript — the 2D capture clears to the project's colour", () => {
  // The editor clears to the project's colour each frame (`renderer_viewport.cpp:750-752`), as ours does.
  it('leaves the default clear colour as the project set it', () => {
    const gd = bootstrap({ previews: true });
    expect(gd).not.toContain('set_default_clear_color');
  });
});

describe('bootstrapScript — a non-tool script never runs under previews', () => {
  /**
   * Like the editor, the default pauses the tree first, stops AnimationPlayers, never steps
   * physics and runs no plain script's `_ready`, which could hide a node or overwrite a value
   * the `.tscn` describes. The editor runs `@tool` scripts, so the reference does too.
   */
  it('strips a non-tool script before the scene enters the tree', () => {
    const gd = bootstrap({ previews: true });
    expect(gd).toMatch(/_prepare_preview_tree\(target\)/);
    // Before add_child, or `_ready` has already fired by the time it runs.
    expect(gd.indexOf('_prepare_preview_tree(target)')).toBeLessThan(gd.indexOf('func _render_3d'));
    expect(gd).toMatch(/is_tool\(\)/);
  });

  it('leaves scripts alone under --no-previews, which asks for runtime semantics', () => {
    const gd = bootstrap({ previews: false });
    expect(gd).toMatch(/if PREVIEWS or IN_GAME:\n\t\t_prepare_preview_tree\(target\)/);
    expect(gd).toMatch(/const IN_GAME := false/);
    expect(gd).toMatch(/const PREVIEWS := false/);
  });
});

describe('--set', () => {
  it('reads the node path, the property and the text after the first =', () => {
    expect(parseSet('HUD/Score:text="a=b"')).toEqual({ path: 'HUD/Score', property: 'text', text: '"a=b"' });
  });

  it('collects each write in order', () => {
    const { hostCalls } = parseArgs(['a.tscn', '--set', 'A:visible=false', '--set', 'B:z_index=3']);
    expect(hostCalls.map(({ path }) => path)).toEqual(['A', 'B']);
  });

  it('refuses a write that names no property', () => {
    expect(() => parseSet('HUD/Score=1')).toThrow(/expects <path>:<property>=<variant text>/);
  });

  it('applies each write with str_to_var before the capture', () => {
    const script = bootstrap({
      hostCalls: [{ path: 'Cube', property: 'position', text: 'Vector3(1, 0, 0)' }],
    });
    expect(script).toContain('["set", "Cube", "position", "Vector3(1, 0, 0)"],');
  });
});

describe('--call', () => {
  it('waits for a frame before the first edit and between later writes when requested', () => {
    const { hostCalls } = parseArgs([
      'a.tscn',
      '--settle',
      '--call',
      'A:make_current',
      '--settle',
      '--set',
      'B:current=true',
    ]);
    expect(hostCalls.map((call) => call.method ?? call.property ?? call.settle)).toEqual([
      true,
      'make_current',
      true,
      'current',
    ]);
    const script = bootstrap({ hostCalls });
    expect(script.match(/\["settle"\]/g)).toHaveLength(2);
    expect(script.match(/await _apply_host_calls\(target\)/g)).toHaveLength(4);
    expect(script).toContain('await _converge(target.get_viewport())');
    expect(script).toContain('_capture_frame = Engine.get_process_frames() + NEVER_SETTLES_CAPTURE_FRAME');
    const argv = renderArgv('/tmp/test', { resizes: 1, hostCalls });
    expect(Number(argv[argv.indexOf('--quit-after') + 1])).toBeGreaterThan(4 * NEVER_SETTLES_CAPTURE_FRAME);
    expect(argv).toEqual(renderArgv('/tmp/test', { resizes: 3 }));
    expect(argv).toEqual(['--path', '/tmp/test', ...renderArgv(null, { resizes: 1, hostCalls })]);
  });

  it('reads the node path and the method of a call with no arguments', () => {
    expect(parseCall('Cameras/B:make_current')).toEqual({
      path: 'Cameras/B',
      method: 'make_current',
      args: [],
    });
  });

  it('splits the arguments on ; so a Variant text keeps its commas', () => {
    expect(parseCall('A:look_at=Vector3(1, 2, 3);true').args).toEqual(['Vector3(1, 2, 3)', 'true']);
  });

  it('keeps each call in order with each write', () => {
    const { hostCalls } = parseArgs(['a.tscn', '--call', 'A:make_current', '--set', 'B:current=true']);
    expect(hostCalls.map((call) => call.method ?? call.property)).toEqual(['make_current', 'current']);
  });

  it('refuses a call that names no method', () => {
    expect(() => parseCall('Camera')).toThrow(/expects <path>:<method>/);
  });

  it('refuses an empty argument, which Godot reads as null and the scene cannot', () => {
    expect(() => parseCall('Camera:clear_current=')).toThrow(/an empty argument/);
  });

  it('calls each method with the str_to_var of each argument', () => {
    const script = bootstrap({ hostCalls: [{ path: 'A', method: 'clear_current', args: ['false'] }] });
    expect(script).toContain('["call", "A", "clear_current", ["false"]],');
  });
});

describe('parseArgs', () => {
  it('can save the captured viewport counters on software and timed renders', () => {
    const args = ['a.tscn', '--report', 'counts.json'];
    expect(parseArgs(args)).toMatchObject({ report: 'counts.json', gpuTimeFrames: 0 });
    expect(parseArgs([...args, '--gpu-time', '60'])).toMatchObject({
      report: 'counts.json',
      gpuTimeFrames: 60,
    });
    expect(parseArgs(['a.tscn']).report).toBeNull();
  });

  it.each([
    ['--report'],
    ['--report', '--no-previews'],
    ['--report', 'first.json', '--report', 'second.json'],
    ['--report', './a.tscn'],
    ['--out', 'a.png', '--report', './a.png'],
    ['--emit-bounds', '--out', 'a.png', '--report', 'a.bounds.json'],
  ])('refuses a missing, repeated or overlapping report target in %s', (...args) => {
    expect(() => parseArgs(['a.tscn', ...args])).toThrow(/--report/);
  });

  it('takes the scene as the sole positional argument', () => {
    expect(parseArgs(['scenes/fixtures/unit-plane-mesh.tscn']).scene).toBe(
      'scenes/fixtures/unit-plane-mesh.tscn'
    );
  });

  it('defaults to the frame our own capture produces, and previews to on', () => {
    // A bare `ref:godot` and a bare `ref:ours` put a probe at (x, y) on the same surface point
    // only with the same pixels and the same aspect ratio.
    const args = parseArgs(['a.tscn']);
    expect(frameSizeOf(args)).toEqual({ width: CANVAS_CAPTURE.width, height: CANVAS_CAPTURE.height });
    expect(args.previews).toBe(true);
  });

  it('reads camera placement as two vec3 triples', () => {
    const args = parseArgs(['a.tscn', '--camera', '0,1.5,4', '--look-at', '0,1,0']);
    expect(args.camera).toEqual([0, 1.5, 4]);
    expect(args.lookAt).toEqual([0, 1, 0]);
  });

  it('collects repeated --probe flags in order', () => {
    const args = parseArgs(['a.tscn', '--probe', '10,20', '--probe', '30,40']);
    expect(args.probes).toEqual([
      [10, 20],
      [30, 40],
    ]);
  });

  it('turns the previews off with --no-previews, for runtime-semantics renders', () => {
    expect(parseArgs(['a.tscn', '--no-previews']).previews).toBe(false);
  });

  it('rejects a --camera without three components rather than rendering a wrong frame', () => {
    expect(() => parseArgs(['a.tscn', '--camera', '0,1'])).toThrow(/three/i);
  });

  it('leaves 2D-or-3D to the engine unless --mode says otherwise', () => {
    expect(parseArgs(['a.tscn']).mode).toBe('auto');
    expect(parseArgs(['a.tscn', '--mode', '2d']).mode).toBe('2d');
    expect(parseArgs(['a.tscn', '--mode', '3D']).mode).toBe('3d');
  });

  it('rejects an unknown --mode instead of falling back to a camera the scene has no use for', () => {
    expect(() => parseArgs(['a.tscn', '--mode', 'canvas'])).toThrow(/auto\|2d\|3d/);
  });

  it('takes 2d-root, the mode that renders the scene as the root window', () => {
    expect(parseArgs(['a.tscn', '--mode', '2d-root']).mode).toBe('2d-root');
    expect(parseArgs(['a.tscn', '--mode', '2D-ROOT']).mode).toBe('2d-root');
  });

  it('takes in-game, the mode that renders the scene as the game starts it', () => {
    expect(parseArgs(['a.tscn', '--mode', 'in-game']).mode).toBe('in-game');
    expect(parseArgs(['a.tscn', '--mode', 'In-Game', '--debug-collisions']).debugCollisions).toBe(true);
  });

  it.each([
    ['--scene-camera', ['--scene-camera']],
    ['--scene-camera', ['--scene-camera', 'Level/Camera']],
    ['--no-previews', ['--no-previews']],
    ['--camera', ['--camera', '0,1,4']],
    ['--look-at', ['--look-at', '0,0,0']],
    ['--frame', ['--frame']],
    ['--fov', ['--fov', '60']],
    ['--emit-bounds', ['--emit-bounds']],
    ['--width', ['--width', '800']],
    ['--height', ['--height', '600']],
  ])('refuses --mode in-game with %s, which the mode would ignore', (flag, given) => {
    const expected = new RegExp(`--mode in-game cannot take ${flag}: `);
    expect(() => parseArgs(['a.tscn', '--mode', 'in-game', ...given])).toThrow(expected);
    // Order must not matter: the flag may come first.
    expect(() => parseArgs(['a.tscn', ...given, '--mode', 'in-game'])).toThrow(expected);
  });

  it.each([
    ['--scene-camera', { sceneCamera: true }],
    ['--no-previews', { previews: false }],
    ['--camera', { camera: [0, 1, 4] }],
    ['--look-at', { lookAt: [0, 0, 0] }],
    ['--frame', { frame: true }],
    ['--fov', { fovExplicit: true }],
    ['--emit-bounds', { boundsOut: '/tmp/bounds.json' }],
    ['--width', { width: 800 }],
    ['--height', { height: 600 }],
  ])('refuses the renderReference option behind %s as the command line does', async (flag, option) => {
    await expect(
      renderReference({
        scene: join(REPO_ROOT, 'scenes/fixtures/unit-plane-mesh.tscn'),
        out: '/tmp/never.png',
        mode: 'in-game',
        ...option,
      })
    ).rejects.toThrow(new RegExp(`--mode in-game cannot take ${flag}: `));
  });

  it('takes the flags in-game ignores with every other mode', () => {
    expect(() => parseArgs(['a.tscn', '--mode', '3d', '--scene-camera', '--no-previews'])).not.toThrow();
  });
});

describe('resolveProjectRoot', () => {
  it('finds the nearest ancestor holding a project.godot', () => {
    const scene = join(REPO_ROOT, 'scenes/demos/3d/graphics_settings/control.tscn');
    expect(resolveProjectRoot(scene)).toBe(join(REPO_ROOT, 'scenes/demos/3d/graphics_settings'));
  });

  it("falls back to the scene's own directory when no project.godot exists", () => {
    // scenes/fixtures has no project file, and its res:// paths are relative to itself.
    const scene = join(REPO_ROOT, 'scenes/fixtures/unit-plane-mesh.tscn');
    expect(resolveProjectRoot(scene)).toBe(join(REPO_ROOT, 'scenes/fixtures'));
  });

  it('does not escape past the repo into an unrelated ancestor project', () => {
    const scene = join(REPO_ROOT, 'scenes/fixtures/unit-plane-mesh.tscn');
    expect(resolveProjectRoot(scene).startsWith(join(REPO_ROOT, 'scenes'))).toBe(true);
  });
});

describe('projectConfig', () => {
  const withDefaultEnv = [
    '[application]',
    'config/name="Graphics Settings"',
    '',
    '[rendering]',
    'environment/defaults/default_environment="res://default_env.tres"',
    'anti_aliasing/quality/msaa_3d=2',
  ].join('\n');

  it('drops a default_environment the source project declares', () => {
    const ini = projectConfig(writesOf(withDefaultEnv), { width: 400, height: 300 });
    expect(ini).not.toMatch(/default_environment/);
  });

  it('keeps the source project’s other rendering settings', () => {
    const ini = projectConfig(writesOf(withDefaultEnv), { width: 400, height: 300 });
    expect(ini).toMatch(/anti_aliasing\/quality\/msaa_3d=2/);
  });

  it('imports on one thread, because the parallel font import deadlocks', () => {
    const ini = projectConfig([], { width: 640, height: 480 });
    expect(ini).toMatch(/^editor\/import\/use_multiple_threads=false$/m);
  });

  it('overrides a source project that turns threaded import on', () => {
    const ini = projectConfig(writesOf('[editor]\nimport/use_multiple_threads=true'), {
      width: 640,
      height: 480,
    });
    expect(ini).not.toMatch(/use_multiple_threads=true/);
  });

  it('pins the viewport size so a reference render is reproducible', () => {
    const ini = projectConfig([], { width: 640, height: 480 });
    expect(ini).toMatch(/window\/size\/viewport_width=640/);
    expect(ini).toMatch(/window\/size\/viewport_height=480/);
  });

  /**
   * `low_processor_mode` redraws only on change, so a settled scene never resumes the
   * bootstrap's `frame_post_draw` await, and the render ends "produced no image (exit 0)" with an
   * empty stderr. Godot recommends the setting for UI projects.
   */
  it('drops low_processor_mode, which stops the frame the capture awaits', () => {
    const source = '[application]\nconfig/name="Tool"\nrun/low_processor_mode=true';
    const ini = projectConfig(writesOf(source), { width: 400, height: 300 });
    expect(ini).not.toMatch(/low_processor_mode/);
    expect(ini).toMatch(/config\/name="Tool"/);
  });

  it('overrides a source viewport size rather than emitting the key twice', () => {
    const source = '[display]\nwindow/size/viewport_width=1152\nwindow/size/viewport_height=648';
    const ini = projectConfig(writesOf(source), { width: 400, height: 300 });
    expect(ini.match(/window\/size\/viewport_width=/g)).toHaveLength(1);
    expect(ini).toMatch(/window\/size\/viewport_width=400/);
  });

  it('drops the feature overrides of a setting it pins, which beat the pinned value', () => {
    const source =
      '[display]\nwindow/size/viewport_height.x86_64=200\n"window/size/viewport_width. pc "=100\nwindow/size/mode.linux=3';
    const ini = projectConfig(writesOf(source), { width: 400, height: 300, pinWindowToViewport: true });
    expect(ini).not.toMatch(/x86_64|pc|mode/);
    expect(ini).toMatch(/window\/size\/viewport_height=300/);
  });

  it('drops a pinned setting under every heading that gives its name', () => {
    const source = '[display/window]\nsize/viewport_height=200\n[application/run]\nlow_processor_mode=true';
    const ini = projectConfig(writesOf(source), { width: 400, height: 300 });
    expect(ini).not.toMatch(/=200|low_processor_mode/);
  });

  it('keeps the custom features, which turn overrides of other settings on', () => {
    const source = 'config_version=5\n_custom_features="demo"\n\n[gui]\ntheme/default_theme_scale.demo=2.0';
    const ini = projectConfig(writesOf(source), { width: 400, height: 300 });
    expect(ini.slice(0, ini.indexOf('_custom_features="demo"'))).not.toMatch(/^\[/m);
    expect(ini).toMatch(/theme\/default_theme_scale\.demo=2\.0/);
  });

  it('keeps a value over several lines whole, whatever its lines look like', () => {
    const description = 'config/description="A tool\n[autoload]\nwindow/size/viewport_width=9"';
    const input = 'jump={\n"deadzone": 0.2,\n"events": []\n}';
    const ini = projectConfig(writesOf(`[application]\n${description}\n[input]\n${input}`), {
      width: 400,
      height: 300,
    });
    expect(ini).toContain(description);
    expect(ini).toContain(input);
  });

  it('turns override.cfg off, which Godot loads over the pinned settings', () => {
    const source = '[application]\nconfig/disable_project_settings_override=false';
    const ini = projectConfig(writesOf(source), { width: 400, height: 300 });
    expect(ini.match(/config\/disable_project_settings_override=\w+/g)).toEqual([
      'config/disable_project_settings_override=true',
    ]);
  });

  /**
   * The root-window arm captures the window, so the window is the project-viewport rectangle. A
   * source override or a fullscreen window mode resizes it, and the stretch transform scales the
   * picture to a rect the previewer's 2D stage never draws.
   */
  const windowOverrides = [
    '[display]',
    'window/size/window_width_override=1920',
    'window/size/window_height_override=1080',
    'window/size/mode=3',
  ].join('\n');

  it('drops the window-size overrides when the window IS the capture', () => {
    const ini = projectConfig(writesOf(windowOverrides), {
      width: 1152,
      height: 648,
      pinWindowToViewport: true,
    });
    expect(ini).not.toMatch(/window_width_override/);
    expect(ini).not.toMatch(/window_height_override/);
    expect(ini).not.toMatch(/window\/size\/mode=/);
    expect(ini).toMatch(/window\/size\/viewport_width=1152/);
  });

  it('keeps them otherwise, so no render that does not capture the window moves', () => {
    const ini = projectConfig(writesOf(windowOverrides), { width: 400, height: 300 });
    expect(ini).toMatch(/window_width_override=1920/);
    expect(ini).toMatch(/window\/size\/mode=3/);
  });

  describe('for the game', () => {
    const gameIni = projectConfig(writesOf(`${withDefaultEnv}\n${windowOverrides}`), {
      width: 1152,
      height: 648,
      inGame: true,
    });

    it('keeps the default environment, which the game starts with', () => {
      expect(gameIni).toMatch(/default_environment="res:\/\/default_env.tres"/);
    });

    it('keeps the window size, and drops only the window mode, whose screen is unknown', () => {
      expect(gameIni).toMatch(/window_width_override=1920/);
      expect(gameIni).toMatch(/window_height_override=1080/);
      expect(gameIni).not.toMatch(/window\/size\/mode=/);
    });
  });
});

/**
 * `main/main.cpp` and the `SceneTree` constructor hand some settings to the root `Window` only,
 * so a `SubViewport` keeps the class default and the 2D capture cannot observe them.
 * `--mode 2d-root` renders the scene as the root window, and the SubViewport arm reports each
 * such setting whose live root value differs from its own.
 */
describe('root-window-only viewport settings', () => {
  it('cites, for every listed property, where Godot applies it and where the default lives', () => {
    expect(ROOT_ONLY_VIEWPORT_PROPERTIES.length).toBeGreaterThan(0);
    for (const entry of ROOT_ONLY_VIEWPORT_PROPERTIES) {
      expect(entry.property).toMatch(/^[a-z0-9_]+$/);
      expect(entry.setting).toMatch(/^[a-z0-9_]+\//);
      // A `file:line` into the engine, never a fixture or an issue number, so a reader can
      // re-derive the list.
      expect(entry.appliedAt).toMatch(/^(main|scene)\/.+\.(cpp|h):\d+(-\d+)?$/);
      expect(entry.defaultAt).toMatch(/^scene\/main\/viewport\.h:\d+$/);
    }
  });

  it('names the two Godot call sites the whole limitation rests on', () => {
    const applied = ROOT_ONLY_VIEWPORT_PROPERTIES.map((e) => e.appliedAt);
    const settings = ROOT_ONLY_VIEWPORT_PROPERTIES.map((e) => e.setting);
    expect(settings).toContain('gui/common/snap_controls_to_pixels');
    expect(settings).toContain('rendering/2d/snap/snap_2d_transforms_to_pixel');
    expect(settings).toContain('rendering/2d/snap/snap_2d_vertices_to_pixel');
    expect(applied.some((at) => at.startsWith('main/main.cpp:'))).toBe(true);
    expect(applied.some((at) => at.startsWith('scene/main/scene_tree.cpp:'))).toBe(true);
  });

  /**
   * The comparison reads both viewports' live values, so it stays correct if an engine starts to
   * propagate one of these. `Object.get()` on a name Godot does not expose returns null on both
   * sides, which compares equal, so the script proves each name exists before it compares.
   */
  it('asks the engine for every listed property by name', () => {
    const script = bootstrap({ mode: '2d' });
    for (const { property } of ROOT_ONLY_VIEWPORT_PROPERTIES) {
      expect(script).toContain(`"${property}"`);
    }
  });

  it('proves each name exists on both viewports before comparing values', () => {
    const script = bootstrap({ mode: '2d' });
    expect(script).toContain('get_property_list()');
    expect(script).toContain('missing');
  });
});

describe('rootOnlyDriftMessage', () => {
  const drifted = {
    drift: [
      {
        property: 'gui_snap_controls_to_pixels',
        root: 'false',
        nested: 'true',
      },
    ],
    missing: [],
  };

  it('says nothing when the SubViewport agrees with the root window', () => {
    expect(rootOnlyDriftMessage({ drift: [], missing: [] })).toBeNull();
    expect(rootOnlyDriftMessage(null)).toBeNull();
  });

  it('names the setting, both values, and the mode that can answer', () => {
    const message = rootOnlyDriftMessage(drifted);
    expect(message).toContain('gui/common/snap_controls_to_pixels');
    expect(message).toContain('gui_snap_controls_to_pixels');
    expect(message).toContain('main/main.cpp:4577-4578');
    expect(message).toContain('scene/main/viewport.h:267');
    expect(message).toMatch(/root window false/);
    expect(message).toMatch(/this capture true/);
    expect(message).toContain('--mode 2d-root');
  });

  it('puts the setting and the remedy on the FIRST line, which is all a batch log keeps', () => {
    // `scripts/compare-docs/*` log only `error.message.split('\n')[0]` per scene.
    const [first] = rootOnlyDriftMessage(drifted).split('\n');
    expect(first).toContain('gui/common/snap_controls_to_pixels');
    expect(first).toContain('--mode 2d-root');
  });

  it('reports a name the engine no longer exposes as a harness bug, not a clean run', () => {
    const message = rootOnlyDriftMessage({ drift: [], missing: ['gui_snap_controls_to_pixels'] });
    expect(message).toContain('gui_snap_controls_to_pixels');
    expect(message).toContain('ADD_PROPERTY');
    // A missing name means the comparison proved nothing, so it does not read as agreement.
    expect(message).not.toMatch(/agrees/);
  });
});

/**
 * The two 2D arms. The SubViewport arm stays the default, since xvfb window management cannot
 * resize it. `2d-root` answers for the settings nothing nested can observe.
 */
describe('--mode 2d-root renders the scene as the root window', () => {
  it('adds the scene where SceneTree adds a main scene, not under a SubViewport', () => {
    const script = bootstrap({ mode: '2d-root' });
    expect(script).toContain('const ROOT_WINDOW := true');
    expect(script).toContain('get_tree().root.add_child(target)');
    expect(script).toContain('_save_capture(get_tree().root)');
  });

  it('asks for the particle advance the moment the subtree enters the tree, as the other arms do', () => {
    const lines = bootstrap({ mode: '2d-root', particles: 0.5 }).split('\n');
    const at = lines.indexOf('\tget_tree().root.add_child(target)');
    expect(at).toBeGreaterThan(-1);
    expect(lines[at + 1]).toBe('\t_advance_particles(target)');
  });

  it('still reports itself as a 2D render, since that is how the pair is made', () => {
    // `__ref_mode.txt` pairs this image with the previewer's 2D capture. Both arms draw the same
    // rectangle, so both say "2d".
    const script = bootstrap({ mode: '2d-root' });
    expect(script).toContain('var two_d := MODE == "2d" or MODE == "2d-root"');
  });

  it('leaves the SubViewport arm in place as the default', () => {
    const script = bootstrap({ mode: '2d' });
    expect(script).toContain('const ROOT_WINDOW := false');
    expect(script).toContain('var vp := SubViewport.new()');
    expect(script).toContain('_report_root_only_drift(vp)');
  });

  it('never reports drift from the root-window arm, which has nothing nested to compare', () => {
    // The root window's values are the ones in force there, so a report would compare the capture
    // against itself.
    expect(bootstrap({ mode: '2d-root' })).toContain('const DRIFT_OUT := ""');
    expect(bootstrap({ mode: '2d' })).not.toContain('const DRIFT_OUT := ""');
  });
});

describe('--mode in-game renders the scene as the game starts it', () => {
  const script = bootstrap({ mode: 'in-game' });

  it('adds the scene to the root window, which the game does, and saves the root capture', () => {
    expect(script).toContain('get_tree().root.add_child(target)');
    expect(script).toContain('_save_capture(get_tree().root)');
  });

  it('adds no camera and no preview lighting, and hides no canvas', () => {
    const body = script.slice(
      script.indexOf('func _render_in_game'),
      script.indexOf('func _run_skeleton_stacks')
    );
    expect(body).not.toMatch(
      /_place_camera|_apply_preview_lighting|_hide_2d|_disable_2d_cameras|set_default_clear_color/
    );
  });

  it('removes every script, a tool script too, and pauses the tree so the time stays 0', () => {
    expect(script).toContain('const IN_GAME := true');
    expect(script).toContain('script != null and (IN_GAME or not script.is_tool())');
    expect(script).toContain('if PREVIEWS or IN_GAME:\n\t\tget_tree().paused = true');
  });

  it('stops no player after ready, which is the freeze the editor view runs', () => {
    expect(script).toContain('const PREVIEWS := false');
    expect(bootstrap({ mode: '3d' })).toContain('const PREVIEWS := true');
  });

  it('runs a Skeleton2D modification stack after the scene enters the tree, as the game does', () => {
    const body = script.slice(
      script.indexOf('func _render_in_game'),
      script.indexOf('func _run_skeleton_stacks')
    );
    expect(body.indexOf('add_child(target)')).toBeLessThan(body.indexOf('_run_skeleton_stacks(target)'));
  });

  it('asks for the particle advance before the scene enters the tree, where a 3D emitter spends it', () => {
    const body = script.slice(
      script.indexOf('func _render_in_game'),
      script.indexOf('func _run_skeleton_stacks')
    );
    expect(body.indexOf('_advance_particles(target)')).toBeLessThan(body.indexOf('add_child(target)'));
  });

  it('reports itself as in-game, since neither 2D nor 3D describes the image', () => {
    expect(script).toContain('return "in-game"');
  });
});

describe('bootstrapScript — the capture of an opaque viewport', () => {
  it('holds no alpha, which GLES3 leaves in the image where a surface subtracts', () => {
    expect(bootstrap()).toContain(
      '\tif not source.transparent_bg:\n\t\timage.convert(Image.FORMAT_RGB8)\n\treturn image'
    );
  });
});

describe('bootstrapScript — the capture of an HDR viewport', () => {
  it('converts the float image to sRGB before it saves, and the settle comparison reads the raw texels', () => {
    const script = bootstrap();
    expect(script).toContain('_viewport_image(source).save_png(OUT)');
    expect(script).toContain('if source.use_hdr_2d:');
    expect(script).toContain('image.convert(Image.FORMAT_RGBAF)');
    expect(script).toContain('var picture := source.get_texture().get_image().get_data()');
  });

  it('converts no colour of gl_compatibility, whose HDR target holds sRGB numbers', () => {
    const script = bootstrap();
    expect(script).toContain(
      'var is_linear := RenderingServer.get_current_rendering_method() != "gl_compatibility"\n'
    );
    expect(script).toContain('_linear_to_srgb_value(values[index]) if is_linear else values[index]');
  });
});

describe('probePixels', () => {
  it('reads back the exact colour at each requested coordinate', async () => {
    const png = new PNG({ width: 4, height: 4 });
    for (let i = 0; i < png.data.length; i += 4) {
      png.data[i] = 10;
      png.data[i + 1] = 20;
      png.data[i + 2] = 30;
      png.data[i + 3] = 255;
    }
    const idx = (2 * 4 + 1) * 4;
    png.data[idx] = 200;
    png.data[idx + 1] = 100;
    png.data[idx + 2] = 50;

    const buffer = PNG.sync.write(png);
    expect(probePixels(buffer, [[1, 2]])).toEqual([{ x: 1, y: 2, rgb: [200, 100, 50] }]);
    expect(probePixels(buffer, [[0, 0]])).toEqual([{ x: 0, y: 0, rgb: [10, 20, 30] }]);
  });

  it('rejects a probe outside the image instead of returning garbage', () => {
    const png = new PNG({ width: 2, height: 2 });
    const buffer = PNG.sync.write(png);
    expect(() => probePixels(buffer, [[5, 0]])).toThrow(/outside/i);
  });
});

/**
 * The editor preview runs no game logic, so the default pauses the tree: a RigidBody stays where
 * it was authored and a VehicleBody3D does not move its wheels. `--no-previews` asks for runtime
 * semantics, where a body falls.
 */
describe('physics pause follows the previews flag', () => {
  const script = (previews) => bootstrap({ previews });

  it('pauses under the editor previews, so the authored pose is what renders', () => {
    expect(script(true)).toContain('get_tree().paused = true');
    expect(script(true)).toContain('const PREVIEWS := true');
  });

  it('freezes the non-physics drivers only under the previews too', () => {
    // Both halves of "show the authored pose" hang off one flag, so an editor
    // render is wholly frozen and a runtime render is wholly live.
    const editor = script(true).split('\n');
    const freeze = editor.findIndex((l) => l.trim() === '_freeze_game_logic(target)');
    expect(freeze).toBeGreaterThan(-1);
    expect(editor[freeze - 1].trim()).toBe('if PREVIEWS:');
  });

  it('still emits the pause behind the PREVIEWS and IN_GAME gate rather than hard-coding it', () => {
    // A copy of the line outside the `if` would pause a --no-previews render too.
    const lines = script(false).split('\n');
    const pauseLine = lines.findIndex((l) => l.includes('get_tree().paused = true'));
    expect(pauseLine).toBeGreaterThan(-1);
    expect(lines[pauseLine - 1].trim()).toBe('if PREVIEWS or IN_GAME:');
    expect(script(false)).toContain('const PREVIEWS := false');
  });
});

describe('audio for virtual displays', () => {
  it.each([
    ['a software reference', { display: true }, true],
    ['a GPU recording under Xvfb', { display: true, onHostGpu: true, hasDisplay: false }, true],
    ['a recording on the host display', { display: true, onHostGpu: true, hasDisplay: true }, false],
    ['a headless import', { display: false }, false],
  ])('selects the silent driver only under Xvfb for %s', (_name, options, silent) => {
    const { argv } = godotSpawnPlan([], options);
    const driver = argv.indexOf('--audio-driver');
    if (silent) {
      expect(driver).toBeGreaterThan(argv.indexOf('godot'));
      expect(argv[driver + 1]).toBe('Dummy');
    } else {
      expect(driver).toBe(-1);
    }
  });
});

describe('sub-emitter worker count', () => {
  it.each([
    ['a software reference with competing slots', { display: true, orderedEmissions: true }, '1'],
    ['a software reference without sub-emitters', { display: true }, '3'],
    ['a headless import', { display: false, orderedEmissions: true }, '3'],
    ['a host GPU timing', { display: true, onHostGpu: true, orderedEmissions: true }, '3'],
  ])('chooses the worker count for %s', (_name, options, expected) => {
    const plan = godotSpawnPlan([], options, { LP_NUM_THREADS: '3' });
    expect(plan.env.LP_NUM_THREADS).toBe(expected);
  });
});

/**
 * A pass that outlives its budget dies with its engine. Under a display the direct child is
 * `xvfb-run`, so a signal to it alone leaves `godot` running under init, holding an X display
 * lock that blocks the number for every later run.
 */
describe('an expired engine pass is reaped as a process group', () => {
  it('runs the display arm under the group killer, not bare xvfb-run', () => {
    const plan = godotSpawnPlan(['--path', '/tmp/work'], { display: true });
    // `timeout` reaps the group: coreutils' `timeout.c` calls `setpgid` unless `--foreground`,
    // then signals the group on expiry.
    expect(plan.command).toBe('timeout');
    expect(plan.argv.slice(0, 3)).toEqual(['-k', String(ENGINE_KILL_AFTER_S), String(ENGINE_TIMEOUT_S)]);
    // The engine still runs under a display, behind the wrapper.
    expect(plan.argv.slice(3, 5)).toEqual(['xvfb-run', '-a']);
    expect(plan.argv).toContain('godot');
  });

  it('escalates to SIGKILL for an engine that ignores the first signal', () => {
    const plan = godotSpawnPlan([], { display: true });
    expect(plan.argv[0]).toBe('-k');
    expect(Number(plan.argv[1])).toBeGreaterThan(0);
  });

  it('leaves spawnSync a strictly longer backstop, so it never pre-empts the group kill', () => {
    // A backstop at or below the group budget would fire first and signal only the wrapper,
    // which orphans the engine.
    expect(SPAWN_BACKSTOP_MS).toBeGreaterThan((ENGINE_TIMEOUT_S + ENGINE_KILL_AFTER_S) * 1000);
    expect(godotSpawnPlan([], { display: true }).timeoutMs).toBe(SPAWN_BACKSTOP_MS);
  });

  it('keeps the screen flag between the wrapper and the engine when one is asked for', () => {
    const plan = godotSpawnPlan(['--path', '/tmp/work'], {
      display: true,
      screen: { width: 1152, height: 648 },
    });
    const s = plan.argv.indexOf('-s');
    expect(plan.argv[s + 1]).toBe('-screen 0 1152x648x24');
    // xvfb-run's own flags must precede `godot`.
    expect(s).toBeGreaterThan(plan.argv.indexOf('xvfb-run'));
    expect(s).toBeLessThan(plan.argv.indexOf('godot'));
  });

  it('starts the search for a free display at the first server asked for', () => {
    const plan = godotSpawnPlan(['--path', '/tmp/work'], { display: true, firstServer: 108 });
    const n = plan.argv.indexOf('-n');
    expect(plan.argv[n + 1]).toBe('108');
    // Fedora's xvfb-run chooses a free number when it reads -a. A later -n cancels that choice.
    expect(n).toBeGreaterThan(plan.argv.indexOf('xvfb-run'));
    expect(n).toBeLessThan(plan.argv.indexOf('-a'));
    expect(plan.argv.indexOf('-a')).toBeLessThan(plan.argv.indexOf('godot'));
  });

  it('lets Xvfb claim its own display when parallel workers could choose the same number', () => {
    const plan = godotSpawnPlan([], {
      display: true,
      autoDisplay: true,
      firstServer: 108,
      screen: { width: 640, height: 360 },
    });
    const args = plan.argv.slice(plan.argv.indexOf('xvfb-run') + 1, plan.argv.indexOf('godot'));
    expect(args).toContain('-d');
    expect(args).not.toContain('-a');
    expect(args).not.toContain('-n');
    expect(args).toContain('-screen 0 640x360x24');
  });

  it('still runs the headless import arm, which has no wrapper to orphan', () => {
    const plan = godotSpawnPlan(['--headless', '--import'], { display: false });
    expect(plan.command).toBe('timeout');
    expect(plan.argv).not.toContain('xvfb-run');
    expect(plan.argv[plan.argv.indexOf('godot') + 1]).toBe('--headless');
  });

  it('makes the Vulkan loader pick lavapipe, the driver the comparison browser renders on', () => {
    // On a host with a GPU, the loader would otherwise pick the GPU's driver.
    for (const display of [true, false]) {
      const plan = godotSpawnPlan([], { display });
      expect(plan.env).toMatchObject(LAVAPIPE_LOADER_ENV);
    }
  });

  it('falls back to spawning the engine directly where the group killer is absent', () => {
    const plan = godotSpawnPlan(['--path', '/tmp/work'], {
      display: true,
      groupTimeout: false,
    });
    expect(plan.command).toBe('xvfb-run');
    expect(plan.argv).not.toContain('timeout');
  });
});

/** What `runGodot` returns for a pass that finished, with only the fields under test spelled out. */
const pass = (fields) => ({
  status: 0,
  error: null,
  timedOut: false,
  wasKilled: false,
  stdout: '',
  stderr: '',
  ...fields,
});

/**
 * A stalled import leaves assets unimported, and the render would save a picture without them as
 * the reference.
 */
describe('a stalled import pass is never rendered over', () => {
  const stalledPass = pass({ status: 124, timedOut: true, stderr: 'importing fonts' });

  it.each(['timedOut', 'wasKilled'])('classifies a pass that %s as stalled', (end) => {
    expect(enginePassStalled(pass({ [end]: true }))).toBe(true);
  });

  it('classifies a spawn error as stalled', () => {
    expect(enginePassStalled(pass({ status: null, error: new Error('spawn godot ENOENT') }))).toBe(true);
  });

  it('classifies a plain non-zero exit as done', () => {
    expect(enginePassStalled(pass({ status: 1 }))).toBe(false);
  });

  it('throws naming the import pass, the timeout and stderr after two stalls', async () => {
    let runs = 0;
    await expect(importAssets({ run: () => (runs++, stalledPass), restage: async () => {} })).rejects.toThrow(
      new RegExp(`import pass did not finish within ${ENGINE_TIMEOUT_S}s[\\s\\S]*importing fonts`)
    );
    expect(runs).toBe(2);
  });

  it('throws naming the SIGKILL after the system kills both imports', async () => {
    const run = () => pass({ status: 137, wasKilled: true });
    await expect(importAssets({ run, restage: async () => {} })).rejects.toThrow(
      `import pass got a SIGKILL before its limit of ${ENGINE_TIMEOUT_S}s on two tries`
    );
  });

  it('restages a clean project before the second try', async () => {
    const events = [];
    const results = [stalledPass, pass()];
    await importAssets({
      run: () => (events.push('run'), results.shift()),
      restage: async () => events.push('restage'),
    });
    expect(events).toEqual(['run', 'restage', 'run']);
  });

  it('does not retry a plain non-zero exit', async () => {
    let runs = 0;
    await importAssets({ run: () => (runs++, pass({ status: 1 })), restage: async () => {} });
    expect(runs).toBe(1);
  });
});

describe('earlyEnd', () => {
  const LIMIT_MS = ENGINE_TIMEOUT_S * 1000;
  const hasTimeout = spawnSync('timeout', ['--version']).status === 0;
  const IGNORES_SIGTERM = ['bash', '-c', 'trap "" TERM; sleep 20'];
  const expired = { timedOut: true, wasKilled: false };
  const killed = { timedOut: false, wasKilled: true };
  const finished = { timedOut: false, wasKilled: false };

  it.each([
    ['the SIGTERM of the limit', { status: 124, signal: null }, LIMIT_MS, expired],
    ['a SIGKILL of the engine before the limit', { status: null, signal: 'SIGKILL' }, 20_000, killed],
    ['a SIGKILL that a shell reports before the limit', { status: 137, signal: null }, 20_000, killed],
    ['a crash', { status: null, signal: 'SIGSEGV' }, LIMIT_MS, finished],
    ['an exit', { status: 1, signal: null }, LIMIT_MS, finished],
  ])('reads %s', (_what, result, elapsedMs, end) => {
    expect(earlyEnd(result, elapsedMs)).toEqual(end);
  });

  it.skipIf(!hasTimeout)('reads the SIGKILL that timeout(1) sends to an engine that ignores SIGTERM', () => {
    const result = spawnSync('timeout', ['-k', '0.2', '0.2', ...IGNORES_SIGTERM]);
    expect(earlyEnd(result, LIMIT_MS)).toEqual(expired);
  });
});

describe('renderPass', () => {
  const hung = pass({ status: 124, timedOut: true, stdout: 'an engine line', stderr: 'a wrapper line' });
  const drawn = pass();
  const passes = (...results) => vi.fn(() => results.shift());
  const noImage = () => false;

  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  it('renders once more where the engine hangs with no image', () => {
    const run = passes(hung, drawn);
    expect(renderPass({ run, hasImage: noImage })).toBe(drawn);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('says why it renders once more, with the output of the hung engine', () => {
    renderPass({ run: passes(hung, drawn), hasImage: noImage });
    const [[warning]] = console.warn.mock.calls;
    expect(warning).toContain(`did not finish within ${ENGINE_TIMEOUT_S}s`);
    expect(warning).toContain('an engine line');
    expect(warning).toContain('a wrapper line');
  });

  it('gives the second hang to its caller', () => {
    const second = pass({ status: null, timedOut: true });
    const run = passes(hung, second);
    expect(renderPass({ run, hasImage: noImage })).toBe(second);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('keeps the image of an engine that hangs after it saves', () => {
    let isSaved = false;
    const run = vi.fn(() => {
      isSaved = true;
      return hung;
    });
    expect(renderPass({ run, hasImage: () => isSaved })).toBe(hung);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['a crash', pass({ status: 1 })],
    ['an engine that the system kills', pass({ status: 137, wasKilled: true })],
    ['a missing engine', pass({ status: null, error: new Error('spawn godot ENOENT') })],
  ])('does not repeat %s', (_what, result) => {
    const run = passes(result);
    expect(renderPass({ run, hasImage: noImage })).toBe(result);
    expect(run).toHaveBeenCalledTimes(1);
  });
});

/**
 * The pause holds everything driven by NOTIFICATION_*_PROCESS at the load instant, but
 * NOTIFICATION_DRAW is not pause-gated, so a node that catches up at first draw reads one process
 * delta. `--fixed-fps` makes that delta a constant instead of this host's time to the first frame.
 */
describe('the reference renders on a fixed clock', () => {
  it('passes --fixed-fps to the render pass', () => {
    const argv = renderArgv('/tmp/work');
    const at = argv.indexOf('--fixed-fps');
    expect(at).toBeGreaterThan(-1);
    expect(argv[at + 1]).toBe(String(REFERENCE_FIXED_FPS));
  });

  it('keeps the delta under a frame of any emitter that pins its own step', () => {
    // `CPUParticles2D::_update_internal` advances past `preprocess` by whole
    // `1/fixed_fps` steps while `todo >= frame_time`. The corpus pins emitters
    // at 30; a delta below that frame floors the step count to zero, which is
    // what puts both harnesses on the same simulated frame.
    expect(1 / REFERENCE_FIXED_FPS).toBeLessThan(1 / 30);
  });

  it('refuses a non-zero settle without blaming the missing flag', () => {
    // The delta is fixed, so the pause and the previewer's missing hook stop a scene-wide window.
    // The message names them and points at the per-subsystem advance that exists.
    const ask = () => bootstrap({ simSeconds: 0.5 });
    expect(ask).toThrow(/paused before the scene is ever instantiated/);
    expect(ask).toThrow(/--particles/);
  });
});

describe('harnessWarnings', () => {
  it('keeps the warnings the bootstrap prints, from all the engine writes to stderr', () => {
    const stderr = [
      'WARNING: All audio drivers failed, falling back to the dummy driver.',
      'godot-ref: the picture did not settle, so it is captured as it stands',
      '     at: initialize (servers/audio/audio_server.cpp:247)',
    ].join('\n');

    expect(harnessWarnings(stderr)).toEqual([
      'godot-ref: the picture did not settle, so it is captured as it stands',
    ]);
  });
});

describe('the reference shows the collision hints on request', () => {
  // The editor runs a game with `--debug-collisions` (`editor/run/editor_run.cpp:80`), which sets
  // `SceneTree::debug_collisions_hint` (`scene_tree.cpp:942`). The 2D joints read it to draw their
  // marker in a game (`pin_joint_2d.cpp:42-50`).
  it('passes --debug-collisions to the render pass only when asked', () => {
    expect(renderArgv('/tmp/work')).not.toContain('--debug-collisions');
    expect(renderArgv('/tmp/work', { debugCollisions: true })).toContain('--debug-collisions');
  });
});

describe('the render wait fits inside the render pass', () => {
  it('quits after more frames than the longest fog convergence and its quiet window draw', () => {
    const argv = renderArgv('/tmp/work');
    const quitAfter = Number(argv[argv.indexOf('--quit-after') + 1]);

    expect(quitAfter).toBeGreaterThan(NEVER_SETTLES_CAPTURE_FRAME);
  });

  it('cycles over the jitters the previewer weighs', async () => {
    const { VOLUMETRIC_FOG_TEMPORAL_JITTERS } =
      await import('../../packages/textscene-core/src/godot/rendering/environment/volumetricFog.ts');

    expect(FOG_JITTER_CYCLE_FRAMES).toBe(VOLUMETRIC_FOG_TEMPORAL_JITTERS.length);
  });

  it('gives the bootstrap the cycle length, the caps and the quiet window (edge case: the GDScript holds its own copy)', () => {
    expect(bootstrap()).toContain(`const FOG_JITTER_CYCLE_FRAMES := ${FOG_JITTER_CYCLE_FRAMES}`);
    expect(bootstrap()).toContain(`const FOG_HISTORY_MAX_CYCLES := ${FOG_HISTORY_MAX_CYCLES}`);
    expect(bootstrap()).toContain(`const RENDER_QUIET_FRAMES := ${RENDER_QUIET_FRAMES}`);
    expect(bootstrap()).toContain(`const RENDER_QUIET_MSEC := ${RENDER_QUIET_MSEC}`);
    expect(bootstrap()).toContain(`const NEVER_SETTLES_CAPTURE_FRAME := ${NEVER_SETTLES_CAPTURE_FRAME}`);
    expect(bootstrap()).toContain(`const CONVERGENCE_FRAMES := ${CONVERGENCE_FRAMES}`);
  });

  it('captures a scene that never settles at the frame and frame rate core replays relay cycles to', async () => {
    const { HARNESS_CAPTURE } =
      await import('../../packages/textscene-core/src/godot/scene/transformFlushes.ts');

    expect(HARNESS_CAPTURE).toEqual({ frame: NEVER_SETTLES_CAPTURE_FRAME, fixedFps: REFERENCE_FIXED_FPS });
  });

  it('ends the wait at that process frame, so frames spent before it do not move the capture', () => {
    // Process frames count from 0, so the last wait frame is one less than the frames drawn.
    expect(NEVER_SETTLES_CAPTURE_FRAME).toBe(CONVERGENCE_FRAMES + RENDER_WAIT_MAX_FRAMES - 1);
    const wait = bootstrap().split('func _await_rendered')[1].split('\nfunc ')[0];
    expect(bootstrap()).toContain('var _capture_frame := NEVER_SETTLES_CAPTURE_FRAME');
    expect(bootstrap()).toContain('if await _await_rendered(source, _capture_frame):');
    expect(wait).toContain('while Engine.get_process_frames() < last_frame:');
  });

  it('waits for frame history in the effective environment with --no-previews', () => {
    const script = bootstrap();
    const wait = script.split('func _await_rendered')[1].split('\nfunc ')[0];

    expect(wait).toContain('if not (PREVIEWS or IN_GAME) and not _has_frame_history(source):\n\t\treturn');
    const history = script.split('func _has_frame_history')[1].split('\nfunc ')[0];
    expect(history).toContain('_environment_in_effect(source)');
    expect(history).toContain('environment.ssil_enabled');
    expect(history).toContain('_has_fog_history(source)');
  });

  it('captures a still fog view on the frame that samples the last jitter', () => {
    const script = bootstrap();
    const converge = script.split('func _converge')[1].split('\nfunc ')[0];
    const lastJitter = script.split('func _await_last_fog_jitter')[1].split('\nfunc ')[0];

    expect(converge).toMatch(
      /if await _await_rendered\(source, _capture_frame\):\n\t\tawait _await_last_fog_jitter\(source\)/
    );
    expect(lastJitter).toContain('if not _has_fog_history(source):\n\t\treturn');
    expect(lastJitter).toContain(
      '(Engine.get_frames_drawn() + FOG_FRAME_NUMBER_LEAD) % FOG_JITTER_CYCLE_FRAMES != FOG_JITTER_CYCLE_FRAMES - 1'
    );
  });

  it('keeps a scene that never settles on the harness frame, with no wait for the last jitter', () => {
    const wait = bootstrap().split('func _await_rendered')[1].split('\nfunc ')[0];

    expect(wait).toMatch(/^\(source: Viewport, last_frame: int\) -> bool:/);
    expect(wait).toMatch(/RENDER_QUIET_MSEC:\n\t\t\treturn true/);
    expect(wait).toMatch(/captured as it stands"\)\n\treturn false/);
  });

  it('holds the quiet window only while every global transform holds still', () => {
    // A paused tree still runs transform notifications, so a relay cycle moves its nodes on every
    // frame, after the picture has lost them.
    const wait = bootstrap().split('func _await_rendered')[1].split('\nfunc ')[0];

    expect(wait).toMatch(/var now_transforms := _global_transforms\(movers\)/);
    expect(wait).toMatch(/if repeats and now_pending == pending and now_transforms == transforms:/);
  });
});

/**
 * A channel whose value x 255 is fractional moves with the rasteriser, since the blend's tie-break
 * is implementation-defined. Swapping drivers from the CLI tells such a one-step gap apart from a
 * parity defect.
 */
describe('--rendering-driver', () => {
  it('defaults to the engine default rather than naming one', () => {
    expect(parseArgs(['a.tscn']).renderingDriver).toBeNull();
    expect(renderArgv('/tmp/work')).not.toContain('--rendering-driver');
  });

  it('reaches the render pass', () => {
    const args = parseArgs(['a.tscn', '--rendering-driver', 'opengl3']);
    expect(args.renderingDriver).toBe('opengl3');
    const argv = renderArgv('/tmp/work', { renderingDriver: args.renderingDriver });
    expect(argv[argv.indexOf('--rendering-driver') + 1]).toBe('opengl3');
  });

  it('refuses a driver the engine does not have', () => {
    expect(() => parseArgs(['a.tscn', '--rendering-driver', 'directx'])).toThrow(/--rendering-driver/);
  });
});

/**
 * Godot renders with OpenGL 3 when Vulkan does not start, and still writes an image. A
 * Compatibility picture answers a Forward+ parity question wrongly, so the harness compares the
 * method that drew the frame with the one it asked for.
 */
describe('a renderer fallback', () => {
  it("asks for the source project's method without a driver", () => {
    expect(requestedRenderingMethod('gl_compatibility', null)).toBe('gl_compatibility');
  });

  it("asks for the method of the driver the flag names, over the project's", () => {
    expect(requestedRenderingMethod('mobile', 'opengl3')).toBe('gl_compatibility');
  });

  it('answers when the engine drew with the method asked for', () => {
    expect(
      renderingMethodFallbackMessage('forward_plus', { method: 'forward_plus', driver: 'vulkan' })
    ).toBeNull();
  });

  it('refuses a fallback, naming both methods and the way out (error case)', () => {
    const message = renderingMethodFallbackMessage('forward_plus', {
      method: 'gl_compatibility',
      driver: 'opengl3',
    });
    expect(message).toMatch(/asks for forward_plus/);
    expect(message).toMatch(/gl_compatibility \(opengl3\)/);
    expect(message).toMatch(/--rendering-driver/);
  });

  it('answers when the bootstrap wrote no report (edge case)', () => {
    expect(renderingMethodFallbackMessage('forward_plus', null)).toBeNull();
  });

  it('reads counters from the captured viewport after the pause and before any timing frames', () => {
    const script = bootstrap({ rendererOut: '/tmp/r.json' });
    expect(script).toContain('const RENDERER_OUT := "/tmp/r.json"');
    expect(script).toContain('RenderingServer.get_current_rendering_method()');
    const read = script.indexOf('_write_renderer(source)\n');
    expect(read).toBeGreaterThan(script.indexOf('get_tree().paused = true'));
    expect(read).toBeGreaterThan(script.indexOf('func _viewport_image(source: Viewport)'));
    expect(read).toBeLessThan(script.indexOf('var image := source.get_texture().get_image()'));
    for (const kind of ['VISIBLE', 'SHADOW', 'CANVAS'])
      expect(script).toContain('_render_info(source, Viewport.RENDER_INFO_TYPE_' + kind + ')');
  });

  it('reports the device that drew the frame', () => {
    expect(bootstrap({ rendererOut: '/tmp/r.json' })).toContain('RenderingServer.get_video_adapter_name()');
  });
});

describe('renderingDeviceMessage', () => {
  it('answers when lavapipe drew a Vulkan frame', () => {
    expect(
      renderingDeviceMessage({
        method: 'forward_plus',
        driver: 'vulkan',
        adapter: 'llvmpipe (LLVM 22.1.8, 256 bits)',
      })
    ).toBeNull();
  });

  it('refuses a Vulkan frame from a GPU, naming the device and the package (error case)', () => {
    const message = renderingDeviceMessage({
      method: 'forward_plus',
      driver: 'vulkan',
      adapter: 'Intel(R) UHD Graphics 630 (CFL GT2)',
    });
    expect(message).toMatch(/Intel\(R\) UHD Graphics 630/);
    expect(message).toMatch(/mesa-vulkan-drivers/);
  });

  it('answers for an OpenGL frame, which Xvfb draws in software on every host (edge case)', () => {
    expect(
      renderingDeviceMessage({
        method: 'gl_compatibility',
        driver: 'opengl3',
        adapter: 'llvmpipe (LLVM 22.1.8, 256 bits)',
      })
    ).toBeNull();
  });

  it('answers when the bootstrap wrote no report (edge case)', () => {
    expect(renderingDeviceMessage(null)).toBeNull();
  });
});

/**
 * The Node3D editor runs no game logic, which the pause mirrors, but it runs particles:
 * `set_process_internal` is called unconditionally on ENTER_TREE. `--particles <seconds>` asks
 * for a named instant, spent through Godot's own settle loop.
 */
describe('--particles advances the emitters by a named number of seconds', () => {
  it('defaults to zero, so no reference already taken through this harness moves', () => {
    expect(PARTICLES_PROCESS_DEFAULT).toBe(0);
    expect(parseArgs(['scene.tscn']).particles).toBe(0);
  });

  it('reads a fractional number of seconds', () => {
    expect(parseArgs(['scene.tscn', '--particles', '0.95']).particles).toBe(0.95);
  });

  it('takes an explicit zero rather than treating it as a missing value', () => {
    expect(parseArgs(['scene.tscn', '--particles', '0']).particles).toBe(0);
  });

  it('rejects a negative advance instead of rendering an unmoved emitter', () => {
    expect(() => parseArgs(['scene.tscn', '--particles', '-1'])).toThrow(/non-negative/);
  });

  it('emits no request at all at the default, so the generated script is inert', () => {
    // The guard is inside `_advance_particles`, so the walk still appears in
    // the source. What must not appear is a call reaching an emitter.
    expect(bootstrap({ particles: 0 })).toContain('const PARTICLES_PROCESS := 0');
  });

  it('asks Godot for the advance through its own API, before any frame runs', () => {
    const lines = bootstrap({ particles: 0.95 }).split('\n');
    expect(lines).toContain('const PARTICLES_PROCESS := 0.95');
    // `_update_internal` zeroes `_requested_process_time` on its first pass. A 2D emitter spends the
    // request at its first draw, so that path asks right after the subtree enters the tree. A 3D
    // emitter spends it at the enter-tree notification, so that path asks before.
    const at3d = lines.indexOf('\tadd_child(target)');
    expect(at3d).toBeGreaterThan(0);
    expect(lines[at3d - 1]).toBe('\t_advance_particles(target)');
    const at2d = lines.indexOf('\tvp.add_child(target)');
    expect(at2d).toBeGreaterThan(-1);
    expect(lines[at2d + 1]).toBe('\t_advance_particles(target)');
    expect(lines).toContain(
      '\temitter.request_particles_process(_settle_seconds(emitter) if PARTICLES_SETTLE else PARTICLES_PROCESS)'
    );
  });

  it('identifies emitters by the native API all four share', () => {
    expect(bootstrap({ particles: 0.5 })).toMatch(
      /ClassDB\.class_has_method\(\w+\.get_class\(\),\s*"request_particles_process"\)/
    );
  });

  it('steps every 2D frame at a zero delta from before any render arm awaits one', () => {
    const body = bootstrap({ particles: 0.5 });
    const hold = body.indexOf(
      '\tif kind == "2d" and (PARTICLES_PROCESS > 0.0 or PARTICLES_SETTLE):\n\t\tEngine.time_scale = 0.0'
    );
    expect(hold).toBeGreaterThan(-1);
    expect(hold).toBeLessThan(body.indexOf('\tmatch kind:'));
  });
});

describe("--particles settle draws each emitter at the previewer's instant", () => {
  it('reads the word as the settle mode', () => {
    expect(parseArgs(['scene.tscn', '--particles', 'settle']).particles).toBe(PARTICLES_SETTLE);
  });

  it('asks for no fixed seconds, only the settle', () => {
    const lines = bootstrap({ particles: PARTICLES_SETTLE }).split('\n');
    expect(lines).toContain('const PARTICLES_PROCESS := 0');
    expect(lines).toContain('const PARTICLES_SETTLE := true');
  });

  it('leaves the settle off for a number of seconds', () => {
    expect(bootstrap({ particles: 0.5 })).toContain('const PARTICLES_SETTLE := false');
  });

  it("spends settleSeconds()' window: the authored preprocess, else a lifetime, half for one_shot", () => {
    const body = bootstrap({ particles: PARTICLES_SETTLE });
    expect(body).toContain('\tif emitter.preprocess > 0.0:\n\t\treturn 0.0');
    expect(body).toContain('return emitter.lifetime * (0.5 if emitter.one_shot else 1.0)');
  });

  it('gives an unseeded emitter the preview seed', () => {
    expect(bootstrap({ particles: PARTICLES_SETTLE })).toContain(
      `\t\temitter.seed = ${DEFAULT_PREVIEW_SEED}`
    );
  });
});

describe('--gpu-time measures Godot on the host GPU', () => {
  it('records the default frames when no count follows the flag', () => {
    expect(parseArgs(['a.tscn', '--gpu-time']).gpuTimeFrames).toBe(GPU_TIME_DEFAULT_FRAMES);
    expect(parseArgs(['a.tscn', '--gpu-time', '--no-previews']).gpuTimeFrames).toBe(GPU_TIME_DEFAULT_FRAMES);
  });

  it('records the count that follows the flag', () => {
    expect(parseArgs(['a.tscn', '--gpu-time', '120']).gpuTimeFrames).toBe(120);
    expect(parseArgs(['--gpu-time', '120', 'a.tscn']).scene).toBe('a.tscn');
  });

  it('records nothing without the flag', () => {
    expect(parseArgs(['a.tscn']).gpuTimeFrames).toBe(0);
  });

  it('refuses a count that is not a whole number (error case)', () => {
    expect(() => parseArgs(['a.tscn', '--gpu-time', '1.5'])).toThrow(
      '--gpu-time needs a whole number, got "1.5"'
    );
  });

  it('refuses the in-game mode, which it never times (error case)', () => {
    expect(() => parseArgs(['a.tscn', '--mode', 'in-game', '--gpu-time'])).toThrow('cannot take --gpu-time');
  });

  it('times either 2D arm', () => {
    expect(parseArgs(['a.tscn', '--mode', '2d', '--gpu-time']).gpuTimeFrames).toBe(GPU_TIME_DEFAULT_FRAMES);
    expect(parseArgs(['a.tscn', '--mode', '2d-root', '--gpu-time']).gpuTimeFrames).toBe(
      GPU_TIME_DEFAULT_FRAMES
    );
  });

  it('refuses a probe, which would read the host-GPU picture as a reference (error case)', () => {
    expect(() => parseArgs(['a.tscn', '--gpu-time', '--probe', '1,2'])).toThrow(
      '--gpu-time cannot take --probe'
    );
  });

  it('names a render that quit before the recording ended, and the hidden window that causes it', () => {
    expect(missingGpuTimeMessage('3d')).toMatch(/Godot quit before it ended\. A window that is hidden/);
    expect(missingGpuTimeMessage('2d')).toMatch(/Godot quit before it ended\. A window that is hidden/);
  });

  it('accepts a recording at the asked size', () => {
    expect(gpuTimeSizeMessage([1073, 1830], { width: 1073, height: 1830 })).toBeNull();
  });

  const DEFAULT_LAYOUT = { width: 1152, height: 648 };
  const NOT_ASKED = { width: null, height: null };
  const untimed = (layout) => ({ onHostGpu: false, askedSize: NOT_ASKED, layout });
  const timed = (width, height) => ({
    onHostGpu: true,
    askedSize: { width, height },
    layout: DEFAULT_LAYOUT,
  });

  describe('the rect a 2D picture draws', () => {
    it("is the previewer's 2D stage, the editor's visible view that lights cull against", () => {
      expect(canvas2DSizeFor(untimed(DEFAULT_LAYOUT))).toEqual({ width: 1275, height: 856 });
    });

    it('grows with a project rect larger than the default stage (edge case)', () => {
      const layout = { width: 1920, height: 1080 };
      expect(canvas2DSizeFor(untimed(layout))).toEqual(layout);
    });

    it("is the project rect on the root window's own arm", () => {
      expect(canvas2DSizeFor({ ...untimed(DEFAULT_LAYOUT), rootWindow: true })).toEqual(DEFAULT_LAYOUT);
    });
  });

  it('saves a 2D picture cut to the project rect at the origin, where the stage draws it', () => {
    const script = bootstrap({
      canvas2DSize: { width: 1275, height: 856 },
      layout2DSize: { width: 1152, height: 648 },
    });
    expect(script).toMatch(/_save_project_rect\(vp\)/);
    expect(script).toContain(
      'get_region(Rect2i(Vector2i.ZERO, LAYOUT_2D_SIZE.min(CANVAS_2D_SIZE))).save_png(OUT)'
    );
  });

  describe('the rect a timed 2D arm draws', () => {
    it("is the previewer's 2D canvas for a timed render, so both times cover the same pixels", () => {
      expect(canvas2DSizeFor(timed(null, null))).toEqual({
        width: 1275,
        height: 856,
      });
    });

    it('is the asked size for a timed render given --width and --height', () => {
      expect(canvas2DSizeFor(timed(1719, 1263))).toEqual({
        width: 1719,
        height: 1263,
      });
    });

    it('takes each asked axis alone, the other from the 2D canvas (edge case)', () => {
      expect(canvas2DSizeFor(timed(1719, null))).toEqual({
        width: 1719,
        height: 856,
      });
    });

    it('keeps an asked size that equals the 3D default (edge case)', () => {
      expect(canvas2DSizeFor(timed(955, 756))).toEqual({
        width: 955,
        height: 756,
      });
    });
  });

  it('lays a timed 2D scene out against the project viewport, inside the bigger timed rect', () => {
    const script = bootstrap({
      canvas2DSize: { width: 1275, height: 856 },
      layout2DSize: { width: 1152, height: 648 },
    });
    expect(script).toContain('const LAYOUT_2D_SIZE := Vector2i(1152, 648)');
    expect(script).toMatch(/if LAYOUT_2D_SIZE != CANVAS_2D_SIZE:\n\t\tvp\.size_2d_override = LAYOUT_2D_SIZE/);
  });

  it('refuses to time the root-window arm at a size other than the project viewport (error case)', () => {
    expect(rootWindowTimedSizeMessage({ width: 1275, height: 856 }, { width: 1152, height: 648 })).toBe(
      '--gpu-time cannot time --mode 2d-root at 1275 x 856: the root window lays the scene out against ' +
        'its own size, not the project viewport of 1152 x 648. Pass --width 1152 --height 648, or time --mode 2d.'
    );
  });

  it('times the root-window arm at the project viewport size', () => {
    expect(rootWindowTimedSizeMessage({ width: 1152, height: 648 }, { width: 1152, height: 648 })).toBeNull();
  });

  it('reads the frame count after --gpu-time, and moves past it', () => {
    expect(gpuTimeFramesAt(['--gpu-time', '60'], 0)).toEqual({ frames: 60, index: 1 });
  });

  it('takes the default frame count when the next argument is no number (edge case)', () => {
    expect(gpuTimeFramesAt(['--gpu-time', '--2d'], 0)).toEqual({ frames: GPU_TIME_DEFAULT_FRAMES, index: 0 });
  });

  it('refuses a frame count of zero (error case)', () => {
    expect(() => gpuTimeFramesAt(['--gpu-time', '0'], 0)).toThrow(/--gpu-time/);
  });

  it('checks a 3D recording against the asked window, whatever the 2D canvas is (edge case)', () => {
    const sizes = { width: 640, height: 480, canvas2DSize: { width: 1275, height: 856 } };
    expect(timedSize('3d', sizes)).toEqual({ width: 640, height: 480 });
  });

  it('checks a 2D recording against the rect the 2D arm drew', () => {
    const sizes = { width: 955, height: 756, canvas2DSize: { width: 1275, height: 856 } };
    expect(gpuTimeSizeMessage([1275, 856], timedSize('2d', sizes))).toBeNull();
    expect(gpuTimeSizeMessage([955, 756], timedSize('3d', sizes))).toBeNull();
  });

  it('refuses a recording the screen resized (error case)', () => {
    expect(gpuTimeSizeMessage([1073, 1050], { width: 1073, height: 1830 })).toBe(
      '--gpu-time asked for 1073 x 1830, but Godot drew 1073 x 1050. The window may not fit the screen.'
    );
  });

  it('keeps the render pass running through the warm-up and the recorded frames', () => {
    const argv = renderArgv('/tmp/work', { gpuTimeFrames: 300 });
    const quitAfter = Number(argv[argv.indexOf('--quit-after') + 1]);
    expect(quitAfter).toBeGreaterThan(NEVER_SETTLES_CAPTURE_FRAME + GPU_TIME_WARMUP_FRAMES + 300);
    expect(argv).toContain('--gpu-profile');
    expect(argv).toContain('--disable-vsync');
  });

  it('adds no timing flag to a plain reference', () => {
    expect(renderArgv('/tmp/work')).not.toContain('--gpu-profile');
  });

  it('leaves the Vulkan loader to pick the host GPU', () => {
    const plan = godotSpawnPlan([], { display: true, onHostGpu: true, hasDisplay: true });
    expect(plan.env.VK_LOADER_DRIVERS_SELECT).toBe(process.env.VK_LOADER_DRIVERS_SELECT);
  });

  it('opens the window on the host screen when there is one', () => {
    const plan = godotSpawnPlan(['--path', '/tmp/work'], {
      display: true,
      onHostGpu: true,
      hasDisplay: true,
    });
    expect(plan.argv).not.toContain('xvfb-run');
  });

  it('falls back to a virtual X server on a host with no screen', () => {
    const plan = godotSpawnPlan(['--path', '/tmp/work'], {
      display: true,
      onHostGpu: true,
      hasDisplay: false,
    });
    expect(plan.argv).toContain('xvfb-run');
  });

  it('records after the 3D capture, with the picture settled', () => {
    const script = bootstrap({ gpuTimeFrames: 300, gpuTimeOut: '/tmp/gpu.json' });
    expect(script).toContain('const GPU_TIME_FRAMES := 300');
    expect(script).toMatch(/_save_capture\(get_viewport\(\)\)\s+await _record_gpu_time\(get_viewport\(\),/);
  });

  it('records after each 2D capture, from the viewport it captured', () => {
    const script = bootstrap({ gpuTimeFrames: 300, gpuTimeOut: '/tmp/gpu.json' });
    expect(script).toMatch(/_save_project_rect\((\w+)\)\s+await _record_gpu_time\(\1,/);
    expect(script).toMatch(
      /_save_capture\(get_tree\(\)\.root\)\s+await _record_gpu_time\(get_tree\(\)\.root,/
    );
  });

  it('keeps the host-GPU picture of a timed run off the lavapipe reference path', () => {
    expect(defaultOutPath({ scene: 'a/b.tscn', gpuTimeFrames: 300 })).toMatch(/output\/b\.host-gpu\.png$/);
    expect(defaultOutPath({ scene: 'a/b.tscn', gpuTimeFrames: 0 })).toMatch(/output\/b\.png$/);
  });

  it('adds no recording to an untimed render (edge case)', () => {
    expect(bootstrap({ gpuTimeFrames: 0, gpuTimeOut: '' })).not.toContain('_record_gpu_time');
  });

  it('refuses an OpenGL driver, which has no RenderingDevice to time (error case)', () => {
    expect(() => parseArgs(['a.tscn', '--gpu-time', '--rendering-driver', 'opengl3'])).toThrow(
      '--gpu-time cannot take --rendering-driver opengl3'
    );
  });
});
