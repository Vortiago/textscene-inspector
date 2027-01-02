#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fixtureFileUrl } from '../../apps/textscene-web/src/corpusRoot.ts';
import { writeEffectStages } from './effectStages.mjs';
import {
  gpuTimeFramesAt,
  nonNegativeNumber,
  parseCall,
  parseSet,
  probePixels,
  reportPath,
  validateShaderTime,
  vec3,
} from './run.mjs';
import { formatOursGpuTime, saturationArg } from './oursGpuTime.mjs';
import { GPU_TIME_WARMUP_FRAMES } from './gpuTime.mjs';
import { hostActivity, hostCounters } from '../perf/hostActivity.mjs';
import { applySceneWrites } from '../visual/sceneWrites.mjs';
import { freeCameraPath, recordedView, sceneCameraPath, withFreeCamera } from './ourCamera.mjs';
import { launchGodotComparisonBrowser, launchHostVulkanBrowser } from '../showcase/browser.mjs';
import { CANVAS_CAPTURE, windowForCanvas } from '../visual/preview/appContract.mjs';
import { pixelSize } from '../visual/preview/pixelSize.mjs';
import {
  createCaptureContext,
  openScene,
  previewPort,
  showDisplayOverlay,
  settledFrame,
  withPreviewBrowser,
} from '../visual/previewServer.mjs';
import { awaitWorkerAnswer } from '../visual/preview/workerFrames.mjs';

// Cross-revision evidence observes the exact fixture URL that this harness opens.
export { fixtureFileUrl };

export function parseArgs(argv) {
  const args = {
    fixture: null,
    out: null,
    probes: [],
    patch: 1,
    frame: false,
    canvas2D: false,
    camera: null,
    lookAt: null,
    sceneCamera: null,
    showCollisions: false,
    hostCalls: [],
    gpuTimeFrames: 0,
    report: null,
    effectStages: null,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    switch (arg) {
      case '--out':
        args.out = argv[++i];
        break;
      case '--patch':
        args.patch = Number(argv[++i]);
        break;
      case '--frame':
        args.frame = true;
        break;
      // The project viewport frame `ref:godot` picks by itself. A mismatch
      // fails instead of capturing the other frame.
      case '--2d':
        args.canvas2D = true;
        break;
      // As `ref:godot --debug-collisions`: Visible Collision Shapes.
      case '--collisions':
        args.showCollisions = true;
        break;
      // As `ref:godot` takes them: the camera replaces the editor orbit on both sides.
      case '--camera':
        args.camera = vec3('--camera', argv[++i]);
        break;
      case '--look-at':
        args.lookAt = vec3('--look-at', argv[++i]);
        break;
      // As `ref:godot` takes it: an optional path, the first Camera3D without one.
      case '--scene-camera':
        args.sceneCamera = argv[i + 1] && !String(argv[i + 1]).startsWith('--') ? argv[++i] : true;
        break;
      // As `ref:godot --set` and `--call`: the same write or call before the capture, in order.
      case '--settle':
        args.hostCalls.push({ settle: true });
        break;
      case '--set':
        args.hostCalls.push(parseSet(argv[++i]));
        break;
      case '--call':
        args.hostCalls.push(parseCall(argv[++i]));
        break;
      case '--effect-stages':
      case '--shadow-maps':
        args.effectStages = reportPath(args.effectStages, argv[++i], arg);
        args.stageSelection = arg === '--shadow-maps' ? 'shadows' : 'effects';
        break;
      case '--time':
        args.shaderTime = nonNegativeNumber('--time', argv[++i]);
        break;
      case '--gpu-time':
        ({ frames: args.gpuTimeFrames, index: i } = gpuTimeFramesAt(argv, i));
        break;
      case '--canvas':
        args.canvas = pixelSize('--canvas', argv[++i]);
        break;
      case '--lavapipe':
        args.lavapipe = true;
        break;
      case '--saturate':
        args.saturate = saturationArg(argv[i + 1]);
        if (args.saturate !== true) i++;
        break;
      case '--draws':
        args.draws = true;
        break;
      case '--cpu':
        args.cpu = true;
        break;
      case '--report':
        args.report = reportPath(args.report, argv[++i]);
        break;
      case '--opening':
        args.opening = reportPath(args.opening, argv[++i], '--opening');
        break;
      case '--probe': {
        const raw = argv[++i];
        const parts = String(raw).split(',').map(Number);
        if (parts.length !== 2 || parts.some((n) => !Number.isFinite(n))) {
          throw new Error(`--probe needs two comma-separated numbers, got "${raw}"`);
        }
        args.probes.push(parts);
        break;
      }
      default:
        if (arg.startsWith('--')) throw new Error(`Unknown flag ${arg}`);
        args.fixture = arg;
    }
  }
  if (!args.fixture) throw new Error('a fixture filename is required');
  validateShaderTime(args);
  if (args.effectStages && (args.gpuTimeFrames || args.out || args.probes.length))
    throw new Error('Run --effect-stages or --shadow-maps separately from --gpu-time, --out and --probe');
  if (args.report && !args.gpuTimeFrames) throw new Error('--report needs --gpu-time');
  if (args.opening && !args.gpuTimeFrames) throw new Error('--opening needs --gpu-time');
  if (args.opening && args.report && resolve(args.opening) === resolve(args.report))
    throw new Error('--opening and --report need different paths');
  if (args.lavapipe && !args.gpuTimeFrames) throw new Error('--lavapipe needs --gpu-time');
  if (args.canvas && args.canvas2D) {
    if (!args.gpuTimeFrames) throw new Error('--2d with --canvas needs --gpu-time');
    // Size the stage, keeping the project rect at the origin as in the timed Godot viewport.
    args.canvas2DFrame = args.canvas;
    args.stageFitsFrame = true;
  }
  if (args.saturate && !args.gpuTimeFrames) throw new Error('--saturate needs --gpu-time');
  if (args.draws && !args.gpuTimeFrames) throw new Error('--draws needs --gpu-time');
  if (args.cpu && !args.gpuTimeFrames) throw new Error('--cpu needs --gpu-time');
  if (args.lookAt && !args.camera) throw new Error('--look-at needs --camera');
  // `ref:godot --2d --scene-camera` keeps the scene's Camera2D, which the previewer never looks through.
  if (args.canvas2D && args.sceneCamera) throw new Error('--scene-camera needs a 3D capture, not --2d');
  if (args.gpuTimeFrames > 0 && (args.probes.length > 0 || args.out)) {
    throw new Error('--gpu-time cannot take --probe or --out');
  }
  return args;
}

export function captureOurs(capture) {
  return withParitySession((browser, baseUrl) => captureOursIn(browser, baseUrl, capture));
}

/** A preview and a browser for captures that measure against Godot, shared by every capture in `work`. */
export function withParitySession(work) {
  return withPreviewBrowser({ ...previewPort('parity'), launchBrowser: launchGodotComparisonBrowser }, work);
}

/** A preview and a browser on the host GPU, the one `ref:godot --gpu-time` times Godot on. */
export function withHostGpuSession(work) {
  return withPreviewBrowser({ ...previewPort('parity'), launchBrowser: launchHostVulkanBrowser }, work);
}

/** One capture in a context of its own, in the session of `browser` and `baseUrl`. */
export function captureOursIn(browser, baseUrl, capture) {
  const still = { ...capture, shaderTime: capture.shaderTime ?? 0 };
  return withSettledScene(browser, baseUrl, still, (_page, buffer) => buffer);
}

/** The timed recording and its inputs. Output paths do not identify the view being compared. */
export async function timedReportIn(browser, baseUrl, { opening, ...capture }) {
  return {
    browser: browser.version(),
    capture,
    recording: await timeOursIn(browser, baseUrl, capture, capture.gpuTimeFrames, opening),
  };
}

/** A `textscene.profile()` recording of `frames` frames after the capture settles, with the GPU timed. */
export function timeOursIn(browser, baseUrl, capture, frames, openingPath) {
  validateShaderTime({ ...capture, gpuTimeFrames: frames });
  if (capture.inGameFrame) throw new Error('--gpu-time cannot take an In-game view');
  return withSettledScene(browser, baseUrl, timedCapture(capture), async (page, opening) => {
    // Start playback after the opening image, when Godot restores its time scale for timing.
    const reason = await showDisplayOverlay(page, 'Play shaders');
    if (reason) throw new Error(reason);
    const before = hostCounters();
    const recording = await profileCanvas(page, frames, capture, opening);
    const host = hostActivity(before, hostCounters());
    // Keep the exact bytes behind openingSha256. Disk I/O must stay outside the measured interval.
    if (openingPath) {
      const path = resolve(openingPath);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, opening);
    }
    return { ...recording, playShaders: true, host };
  });
}

/** A CPU profile samples the page's thread only, so a profiled capture draws there. */
export function timedCapture(capture) {
  return { ...capture, showPerformance: true, ...(capture.cpu && { renderThread: 'page' }) };
}

/**
 * Automatic mode needs a published timing window to choose a count before the warm-up.
 * @canonical Record GPU timings on one settled preview canvas
 */
export async function profileCanvas(page, frames, capture = {}, opening) {
  if (!capture.cpu) return recordCanvas(page, frames, capture, opening);
  const { profileFrameCpu } = await import('../perf/frameCpu.mjs');
  return profileFrameCpu(page, () => recordCanvas(page, frames, capture, opening));
}

async function recordCanvas(page, frames, { saturate, draws, canvas, cpu }, opening) {
  const calibrationFrames = saturate === true ? GPU_TIME_WARMUP_FRAMES : 0;
  const options = { frames, waitForGpu: true };
  if (saturate) options.saturate = saturate;
  if (draws) options.draws = true;
  if (cpu) options.cpuFrames = true;
  const views = await page.evaluate(
    async ({ options, calibrationFrames }) => {
      if (calibrationFrames)
        await globalThis.textscene.profile({ frames: calibrationFrames, waitForGpu: true });
      return globalThis.textscene.profile(options);
    },
    { options, calibrationFrames }
  );
  const recording = onlyRecording(views);
  const actual = recording.device?.canvas;
  if (canvas && (actual?.width !== canvas.width || actual?.height !== canvas.height)) {
    const measured = actual ? `${actual.width}x${actual.height}` : 'no size';
    throw new Error(`expected a ${canvas.width}x${canvas.height} canvas, recorded ${measured}`);
  }
  if (saturate && (recording.mode !== 'saturated' || !(recording.displayTicks < recording.frames))) {
    throw new Error('expected a saturated recording with multiple frames per display tick');
  }
  if (typeof saturate === 'number' && recording.framesPerDisplayFrame !== saturate) {
    throw new Error(`expected ${saturate} frames per display tick, got ${recording.framesPerDisplayFrame}`);
  }
  if (!opening) return recording;
  const openingSha256 = createHash('sha256').update(opening).digest('hex');
  return { ...recording, calibrationFrames, openingSha256 };
}

/** Each effect stage of the settled capture after two frames with Performance on, read one at a time. */
export function effectStagesIn(browser, baseUrl, capture) {
  return withSettledScene(browser, baseUrl, { ...capture, showPerformance: true }, async (page) => {
    const count = await page.evaluate(async (selection) => {
      const endRead = await globalThis.textscene.effectStages(selection);
      try {
        await globalThis.textscene.profile({ frames: 2 });
      } finally {
        globalThis.effectStagesRead = await endRead();
      }
      return globalThis.effectStagesRead.length;
    }, capture.stageSelection);
    const stages = [];
    for (let index = 0; index < count; index++) stages.push(await page.evaluate(base64Stage, index));
    return stages;
  });
}

/** Stage `index` of the page's last read, its texels base64 encoded and then dropped from the page. */
function base64Stage(index) {
  const { texels, ...stage } = globalThis.effectStagesRead[index];
  globalThis.effectStagesRead[index] = null;
  const bytes = new Uint8Array(texels.buffer, texels.byteOffset, texels.byteLength);
  // Chunked: one spread of megabytes of bytes overflows the call stack.
  let text = '';
  for (let at = 0; at < bytes.length; at += 0x8000)
    text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return { ...stage, base64: btoa(text) };
}

/** `profile()` returns a recording for each timed canvas, and only one is the capture's. */
export function onlyRecording(recordings) {
  if (recordings.length !== 1) {
    throw new Error(`expected one timed canvas on the page, got ${recordings.length}`);
  }
  return recordings[0];
}

/** Opens and settles the capture in a context of its own, and hands `read` the page and its picture. */
async function withSettledScene(
  browser,
  baseUrl,
  {
    fixture,
    frame = false,
    canvas = CANVAS_CAPTURE,
    canvas2D = false,
    canvas2DFrame = null,
    stageFitsFrame = false,
    camera = null,
    recordedCamera = null,
    lookAt = null,
    sceneCamera = null,
    showCollisions = false,
    storedDepthRead = null,
    inGameFrame = null,
    shaderTime,
    hostCalls = [],
    framesWrites = framesWritesOf({ frame, canvas2D, hostCalls }),
    showPerformance = false,
    renderThread = undefined,
  },
  read
) {
  // The editor orbit on both sides (ADR-0025), so a probe at (x, y) hits one point. `--frame` fits both.
  const context = await createCaptureContext(browser, {
    frameOnOpen: frame && !framesWrites,
    viewport: windowForCanvas(canvas),
    canvas2D,
    canvas2DFrame,
    stageFitsFrame,
    inGameFrame,
    showPerformance,
  });
  try {
    const page = await context.newPage();
    const cameraPath = await cameraPathOf(page, baseUrl, fixture, {
      camera,
      lookAt,
      sceneCamera,
      recordedCamera,
    });
    const { target, reason: targetReason } = await openScene(page, baseUrl, fixture, {
      canvas2D,
      camera: cameraPath,
      shaderTime,
      storedDepthRead: storedDepthRead ?? undefined,
      renderThread,
      onSlow: (ms) => console.log(`[ours] no network idle within ${ms}ms`),
    });
    if (!target) throw new Error(targetReason);
    await applySceneWrites(page, hostCalls, () => settledFrame(page, target));
    if (framesWrites) await frameWrittenScene(page, target);
    const collisionsReason = showCollisions ? await showDisplayOverlay(page, 'Collisions') : null;
    if (collisionsReason) throw new Error(collisionsReason);
    return await read(page, await settledFrame(page, target));
  } finally {
    await context.close();
  }
}

export function framesWritesOf({ frame = false, canvas2D = false, hostCalls = [] }) {
  return frame && !canvas2D && hostCalls.some((call) => !call.settle);
}

/** With no opening fit, a scene that the writes leave as one point is seen from the editor's distance. */
async function frameWrittenScene(page, target) {
  await settledFrame(page, target);
  await target.hover();
  await page.keyboard.press('f');
  await awaitWorkerAnswer(page);
  await page.mouse.move(0, 0);
}

/**
 * The camera to open the scene through, or undefined for the editor orbit. `--camera` overrides
 * every other choice, as in `ref:godot`.
 */
async function cameraPathOf(page, baseUrl, fixture, { camera, lookAt, sceneCamera, recordedCamera }) {
  const url = new URL(fixtureFileUrl(fixture), baseUrl).href;
  if (recordedCamera || camera) {
    const source = await fixtureText(page, url);
    const { path, text } = recordedCamera
      ? recordedView(source, recordedCamera)
      : {
          path: freeCameraPath(source),
          text: withFreeCamera(source, { camera, lookAt: lookAt ?? undefined }),
        };
    if (text) await page.route(url, (route) => route.fulfill({ body: text }));
    return path;
  }
  if (sceneCamera) return sceneCameraPath(await fixtureText(page, url), sceneCamera) ?? undefined;
  return undefined;
}

async function fixtureText(page, url) {
  return (await page.request.get(url)).text();
}

async function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    console.error(
      'Usage: pnpm ref:ours <fixture.tscn> [--out file.png]   (a fixture of fixtures.ts: pnpm generate:fixtures)'
    );
    console.error(
      '       [--probe x,y] [--patch n] [--frame] [--2d] [--time seconds] [--collisions] [--camera x,y,z] [--look-at x,y,z]'
    );
    console.error(
      '       [--scene-camera [path]] [--settle] [--set path:property=text] [--canvas WIDTHxHEIGHT]'
    );
    console.error(
      '       [--gpu-time [frames] [--lavapipe] [--saturate [count]] [--draws] [--cpu] [--report file.json] [--opening start.png]]'
    );
    console.error(
      '       [--shadow-maps <dir>]   directional and positional D16 depths in Godot reversed Z as floats and PNGs'
    );
    console.error(
      '       [--effect-stages <dir>]   prepass, screen, depth, SSAO, SSIL, previous frame and reflection targets as raw bytes and PNGs'
    );
    process.exit(2);
  }

  if (args.gpuTimeFrames > 0) {
    const { report, ...measurement } = args;
    const withSession = args.lavapipe ? withParitySession : withHostGpuSession;
    const result = await withSession((browser, baseUrl) => timedReportIn(browser, baseUrl, measurement));
    // Keep the CPU and upload counts even when the driver never answers the timer query.
    if (report) {
      const path = resolve(report);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, JSON.stringify(result, null, 2) + '\n');
    }
    if (result.recording.cpuProfile) {
      const { formatFrameCpu } = await import('../perf/frameCpu.mjs');
      console.log(formatFrameCpu(result.recording.cpuProfile));
    }
    console.log(formatOursGpuTime(result.recording));
    return;
  }

  if (args.effectStages) {
    const stages = await withParitySession((browser, baseUrl) => effectStagesIn(browser, baseUrl, args));
    const dir = resolve(args.effectStages);
    await writeEffectStages(dir, stages);
    console.log(`Wrote ${stages.length} effect stages to ${dir}`);
    return;
  }

  const buffer = await captureOurs(args);

  if (args.out) {
    const out = resolve(args.out);
    await mkdir(dirname(out), { recursive: true });
    await writeFile(out, buffer);
    console.log(`Rendered ${out}`);
  }

  for (const { x, y, rgb } of probePixels(buffer, args.probes, { patch: args.patch })) {
    console.log(`  probe ${x},${y} → rgb(${rgb.join(', ')})`);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
