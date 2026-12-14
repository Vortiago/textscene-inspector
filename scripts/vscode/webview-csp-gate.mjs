#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { hash } from 'node:crypto';
import { copyFileSync, cpSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import path from 'node:path';
import { assertExtensionBuilt, driveScene, REPO_ROOT, resolveVscodeBinary } from './driveScene.mjs';
import { blankSceneText, hideSceneNode } from './sceneText.mjs';
import { withSurfaceAlbedo } from './meshEdit.mjs';
import { diffMask, meanColourUnderMask, missingPlaceholderPixels } from './pixels.mjs';
import { checkInk } from '../e2e/canvasChecks.mjs';
import { installTextureWorkProbe } from '../e2e/textureWorkProbe.mjs';
import { TEXTURE_WORK_STATUS_TESTID } from '../visual/preview/appContract.mjs';
import { describeFailedRequests } from '../visual/preview/pageDiagnostics.mjs';

/**
 * The Control fixture whose only ink is text. The preview CSP (`webviewHtml.ts`)
 * is `default-src 'none'` with no `connect-src` or `font-src`, so glyphs come
 * from the outlines of the bundled font, whose bytes ride the script, not a font library that
 * fetches a font (ADR-0069).
 */
const FIXTURE = 'scenes/fixtures/unit-label-2d.tscn';

/**
 * Ink floor for the label scene, far below a passing run: the count scales with
 * the virtual display. A 640x480 Xvfb screen, shared with the source editor,
 * gives a 235x357 canvas and 252 ink pixels. Text that cannot draw takes the
 * count to zero on any display.
 */
const INK_FLOOR = 100;

/**
 * Runs inside the with-text frame: a blob-URL worker must start and answer under
 * the preview CSP (ADR-0042), since procedural textures build in one.
 */
const BLOB_WORKER_PROBE = path.join(REPO_ROOT, 'scripts/vscode/probes/blobWorkerProbe.mjs');

/** A noise too large to build at once (ADR-0104), so the preview's blob-URL worker builds it. */
const NOISE_FIXTURE = 'scenes/fixtures/unit-noisetexture2d-tiled.tscn';

/**
 * Ink floor for the noise scene. Before its texture lands the scene draws nothing, as
 * the text-free label scene reads zero, so any floor above zero shows the texture drew.
 * This one stays far below the sprite's share of even the smallest canvas.
 */
const NOISE_INK_FLOOR = 1000;

/** Reads back, in the noise frame, the workers and replies `installTextureWorkProbe` counted. */
const TEXTURE_WORK_READOUT = path.join(REPO_ROOT, 'scripts/vscode/probes/textureWorkReadout.mjs');

/**
 * The **Dependency hot-reload** scene: one ArrayMesh quad from its own `.tres`. The run
 * recolours the quad on disk while the preview is open, so only the watcher, the host
 * and `provideFile` can bring the new colour to the canvas.
 */
const HOT_RELOAD_FIXTURE = 'scenes/fixtures/unit-arraymesh.tscn';
const HOT_RELOAD_MESH = 'scenes/fixtures/unit-arraymesh-quad.tres';
const HOT_RELOAD_ALBEDO = 'Color(0.9, 0.2, 0.1, 1)';

/**
 * A text glTF with an external `.bin` and an external texture, from the truck town demo.
 * The webview's CSP refuses every fetch, so both must arrive through the provider. Kept
 * at its `res://town/lamp/` path, which the scene names, under its own `project.godot`.
 */
const GLTF_EXTERNAL_DIR = 'scenes/demos/3d/truck_town/town/lamp';
const GLTF_EXTERNAL_SCENE = 'lamp_scene.tscn';

/**
 * A box with an orange `StandardMaterial3D` (albedo 0.8, 0.6, 0.2) in the default
 * environment, so it draws only if the mesh, the material, the lights and the camera
 * all work. Its twin hides the box, and the pixels the two do not share are the box.
 */
const BOX_FIXTURE = 'scenes/fixtures/unit-box-mesh.tscn';
const BOX_NODE = 'Box';

/**
 * Pixel floor for the box, far below its share of the smallest canvas the gate has
 * measured. A box that never drew leaves the scene and its twin identical.
 */
const BOX_PIXEL_FLOOR = 2000;

/**
 * Ceiling on the box's mean blue over its mean red. The albedo's own ratio is 0.25,
 * and a material that lost its colour draws grey or white near 1, so the midpoint
 * tells the two apart under any light the default environment gives.
 */
const BOX_BLUE_TO_RED_CEILING = 0.5;

/** A 2D scene in its own project, so its 320x180 window applies. The goldens check what it draws. */
const IN_GAME_PROJECT = 'scenes/fixtures/in-game';
const IN_GAME_SCENE = 'unit-in-game-camera2d.tscn';
const IN_GAME_READOUT = path.join(REPO_ROOT, 'scripts/vscode/probes/inGameReadout.mjs');
const IN_GAME_INK_FLOOR = 1000;

const OUT_ROOT = path.join(REPO_ROOT, 'scripts/vscode/output/csp-gate');
const BASE_PORT = 9464;

function parseArgs(argv) {
  const opts = { skipBuild: false, verbose: false, headed: false };
  for (const arg of argv) {
    switch (arg) {
      case '--skip-build':
        opts.skipBuild = true;
        break;
      case '--verbose':
        opts.verbose = true;
        break;
      case '--headed':
        opts.headed = true;
        break;
      default:
        throw new Error(`Unknown option: ${arg}`);
    }
  }
  return opts;
}

/**
 * Stages the fixtures and prepares the mesh, light and external shader edits for the live runs.
 */
function prepareScenes() {
  const workspace = path.join(OUT_ROOT, 'workspace');
  rmSync(workspace, { recursive: true, force: true });
  mkdirSync(workspace, { recursive: true });

  const source = path.join(REPO_ROOT, FIXTURE);
  const withText = path.join(workspace, path.basename(source));
  copyFileSync(source, withText);

  const { source: blanked, replacements } = blankSceneText(readFileSync(source, 'utf8'));
  if (replacements === 0) {
    throw new Error(
      `${FIXTURE} carries no \`text = "…"\` assignment, so the text-free twin is ` +
        'identical to it and proves nothing. Point the gate at a scene whose only ink is text.'
    );
  }
  const withoutText = path.join(workspace, 'blanked.tscn');
  writeFileSync(withoutText, blanked);

  const noise = path.join(workspace, path.basename(NOISE_FIXTURE));
  copyFileSync(path.join(REPO_ROOT, NOISE_FIXTURE), noise);

  const hotReload = path.join(workspace, path.basename(HOT_RELOAD_FIXTURE));
  copyFileSync(path.join(REPO_ROOT, HOT_RELOAD_FIXTURE), hotReload);
  const mesh = path.join(workspace, path.basename(HOT_RELOAD_MESH));
  const meshSource = readFileSync(path.join(REPO_ROOT, HOT_RELOAD_MESH), 'utf8');
  writeFileSync(mesh, meshSource);
  const meshEdit = { file: mesh, contents: withSurfaceAlbedo(meshSource, HOT_RELOAD_ALBEDO) };

  const lighting = path.join(workspace, 'hot-reload-light-shader');
  cpSync(path.join(REPO_ROOT, 'scenes/fixtures/hot-reload-light-shader'), lighting, { recursive: true });
  const cloth = path.join(lighting, 'hot-reload-light-shader.tscn');
  const shader = path.join(lighting, 'weave.gdshader');
  const energyEdit = {
    file: cloth,
    contents: readFileSync(cloth, 'utf8').replace('light_energy = 2.1', 'light_energy = 0.25'),
  };
  const shaderEdit = {
    file: shader,
    contents: readFileSync(shader, 'utf8')
      .replace('float weave(', 'instance uniform float weave_offset = 0.0;\n\nfloat weave(')
      .replace('sin(p.x * bands * TAU)', 'cos(p.x * bands * TAU + weave_offset)'),
  };
  // Only the left box gets an offset, although the boxes share a mesh and its material.
  const instanceEdit = {
    file: cloth,
    contents: energyEdit.contents.replace(
      'mesh = SubResource("Box")',
      '$&\ninstance_shader_parameters/weave_offset = 1.25'
    ),
  };
  const shaderEdits = [shaderEdit, instanceEdit, energyEdit];

  const patterns = path.join(workspace, 'hot-reload-shader-include');
  cpSync(path.join(REPO_ROOT, 'scenes/fixtures/hot-reload-shader-include'), patterns, { recursive: true });
  const ribbon = path.join(patterns, 'hot-reload-shader-include.tscn');
  const palette = path.join(patterns, 'shaders/patterns/palette.gdshaderinc');
  const original = readFileSync(palette, 'utf8');
  const recoloured = original.replace('vec3(0.0, 0.0, 1.0)', 'vec3(1.0, 0.0, 0.0)');
  const includeEdits = [
    { file: palette, contents: recoloured },
    { file: palette, contents: null },
    { file: palette, contents: original },
    { file: palette, contents: recoloured },
  ];

  const boxSource = readFileSync(path.join(REPO_ROOT, BOX_FIXTURE), 'utf8');
  const box = path.join(workspace, path.basename(BOX_FIXTURE));
  writeFileSync(box, boxSource);
  const boxHidden = path.join(workspace, 'box-hidden.tscn');
  writeFileSync(boxHidden, hideSceneNode(boxSource, BOX_NODE));

  // The lamp keeps its own project, as in the demo, so only a project root resolves its
  // `res://town/lamp/`. The other scenes stay loose and resolve from their own directory.
  const lampProject = path.join(workspace, 'truck_town');
  mkdirSync(lampProject);
  writeFileSync(path.join(lampProject, 'project.godot'), 'config_version=5\n');
  const lampDir = path.join(lampProject, 'town', 'lamp');
  cpSync(path.join(REPO_ROOT, GLTF_EXTERNAL_DIR), lampDir, { recursive: true });
  const gltfExternal = path.join(lampDir, GLTF_EXTERNAL_SCENE);

  const inGameProject = path.join(workspace, 'in-game');
  mkdirSync(inGameProject);
  for (const file of ['project.godot', IN_GAME_SCENE]) {
    copyFileSync(path.join(REPO_ROOT, IN_GAME_PROJECT, file), path.join(inGameProject, file));
  }
  const inGame = path.join(inGameProject, IN_GAME_SCENE);

  return {
    workspace,
    withText,
    withoutText,
    noise,
    hotReload,
    meshEdits: [meshEdit, { file: mesh, contents: meshSource }, meshEdit],
    cloth,
    energyEdit,
    shaderEdits,
    instanceEdit,
    box,
    boxHidden,
    gltfExternal,
    inGame,
    replacements,
    ribbon,
    includeEdits,
  };
}

class GateResults {
  constructor() {
    this.failures = [];
    this.edits = [];
  }

  check(condition, message) {
    if (!condition) this.failures.push(message);
  }

  get ok() {
    return this.failures.length === 0;
  }
}

/**
 * A blocked `data:` image quotes the whole base64 payload back in its violation
 * message, several hundred kilobytes of it, which buries every other failure.
 */
function brief(value, limit = 200) {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  return text.length > limit ? `${text.slice(0, limit)}… (+${text.length - limit} chars)` : text;
}

/** A failed request with its url cut by `brief`, so a long url leaves room for the rest of the line. */
function briefUrl(request) {
  return { ...request, url: brief(request.url) };
}

/** Assertions every run must satisfy, whatever the scene paints. */
function checkRun(gate, label, report) {
  const where = `[${label}]`;

  // Separated from the ink assertions on purpose: a failed WebGL context also
  // reads back zero ink, and "GL never came up" must not look like "no glyphs".
  gate.check(report.openedVia, `${where} the preview command never opened a panel`);
  gate.check(
    report.sizedCanvas === true,
    `${where} the webview never produced a sized canvas — WebGL context creation failed, ` +
      'so the readback below says nothing about text'
  );
  gate.check(
    report.captureState === 'ready',
    `${where} the preview never reported its capture ready, last state: ${report.captureState}`
  );
  gate.check(
    report.canvasStable === true,
    `${where} the canvas never settled: two consecutive readbacks were still different`
  );
  gate.check(
    !report.canvasReadback?.error,
    `${where} canvas readback failed: ${report.canvasReadback?.error}`
  );

  const webview = report.webview;
  gate.check(
    webview.cspViolations.length === 0,
    `${where} ${webview.cspViolations.length} CSP violation(s) inside the preview: ` +
      webview.cspViolations
        .slice(0, 3)
        .map((entry) => brief(entry.text ?? entry))
        .join(' | ')
  );
  gate.check(
    webview.failedRequests.length === 0,
    `${where} failed request(s) from the preview: ${describeFailedRequests(webview.failedRequests.map(briefUrl))}`
  );
  gate.check(
    webview.consoleErrors.length === 0,
    `${where} ${webview.consoleErrors.length} console error(s) from the preview: ` +
      webview.consoleErrors
        .slice(0, 3)
        .map((entry) => brief(entry.text))
        .join(' | ')
  );
  gate.check(
    webview.offendingHosts.length === 0,
    `${where} the preview talked to ${webview.offendingHosts.join(', ')} — it must load ` +
      "everything from VS Code's local resource origin and the bundle itself"
  );
}

function checkEdit(gate, label, edit) {
  gate.check(edit?.changed === true, `[${label}] the canvas never changed after the disk edit`);
  gate.check(
    edit?.captureState === 'ready',
    `[${label}] the preview never reported its capture ready after the edit, last state: ${edit?.captureState}`
  );
  gate.check(edit?.stable === true, `[${label}] the canvas never settled after the edit`);
  gate.check(
    Number.isFinite(edit?.timing?.messageToReadyMs),
    `[${label}] missing a scene or resource notification followed by a ready preview`
  );
  const record = {
    label,
    changed: edit?.changed ?? false,
    stable: edit?.stable ?? false,
    captureState: edit?.captureState ?? null,
    width: edit?.canvasReadback?.width ?? null,
    height: edit?.canvasReadback?.height ?? null,
    sha256: edit?.sha256 ?? null,
    timing: edit?.timing ?? null,
    freshDiffPixels: null,
  };
  gate.edits.push(record);
  return record;
}

function checkHotReload(gate, label, hotReload, fresh, edit = hotReload.edit) {
  const record = checkEdit(gate, label, edit);
  if (!edit?.canvasPath || !hotReload.canvasPath || !fresh.canvasPath) {
    gate.check(false, `[${label}] no before, edited or fresh canvas to compare`);
    return;
  }
  const freshPng = readFileSync(fresh.canvasPath);
  let diff;
  let before;
  try {
    diff = diffMask(readFileSync(edit.canvasPath), freshPng, 0);
    before = diffMask(readFileSync(hotReload.canvasPath), freshPng, 0);
  } catch (error) {
    gate.check(false, `[${label}] ${error.message}`);
    return;
  }
  record.freshDiffPixels = diff.diffPixels;
  gate.check(
    before.diffPixels > 0,
    `[${label}] the initial canvas matches the fresh edit. The scene never drew or the edit changes nothing`
  );
  gate.check(
    diff.diffPixels === 0,
    `[${label}] the hot-reloaded canvas differs from a cold render of the edit in ${diff.diffPixels} ` +
      `pixel(s), within ${JSON.stringify(diff.bbox)}`
  );
}

/**
 * The box drew, in its material's colour: the pixels its box-free twin does not
 * share are many enough to be the box, and their mean is orange, not grey.
 */
function checkBox(gate, box, hidden) {
  if (!box.canvasPath || !hidden.canvasPath) {
    gate.check(false, '[box] no canvas from the box or its box-free twin to compare');
    return null;
  }
  const boxPng = readFileSync(box.canvasPath);
  let diff;
  try {
    diff = diffMask(boxPng, readFileSync(hidden.canvasPath));
  } catch (error) {
    gate.check(false, `[box] ${error.message}`);
    return null;
  }
  gate.check(
    diff.diffPixels >= BOX_PIXEL_FLOOR,
    `[box] only ${diff.diffPixels} pixel(s) differ from the box-free twin, floor is ` +
      `${BOX_PIXEL_FLOOR}: the box did not draw`
  );
  const colour = meanColourUnderMask(boxPng, diff.mask);
  const blueToRed = colour ? colour.b / Math.max(colour.r, 1) : null;
  gate.check(
    blueToRed !== null && blueToRed <= BOX_BLUE_TO_RED_CEILING,
    `[box] the box's mean colour is ${JSON.stringify(colour)}, blue over red ${blueToRed}, ` +
      `ceiling ${BOX_BLUE_TO_RED_CEILING}: the box did not draw in its orange material`
  );
  return { diffPixels: diff.diffPixels, colour, blueToRed };
}

/**
 * The text glTF loaded: its buffer and texture arrived with no fetch, which `checkRun`'s
 * CSP and console checks prove, and no missing-resource placeholder drew in its place.
 */
function checkGltfExternal(gate, report) {
  if (!report.canvasPath) {
    gate.check(false, '[gltf-external] no canvas to read');
    return;
  }
  const placeholder = missingPlaceholderPixels(readFileSync(report.canvasPath));
  gate.check(
    placeholder === 0,
    `[gltf-external] ${placeholder} missing-placeholder pixel(s): the glTF or its buffer never loaded`
  );
}

/** The preview opened in the In-game mode from the setting, and the game view drew the scene. */
function checkInGame(gate, report) {
  const readout = report.evalResult;
  gate.check(
    readout?.isPressed === true && readout?.showsStage === false,
    `[in-game] the preview did not open in the In-game mode: ${brief(readout)}`
  );
  checkInk(gate, '[in-game]', report.canvasReadback, IN_GAME_INK_FLOOR);
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));

  // The gate rebuilds `apps/textscene-vscode/dist/`, so it must not run beside
  // `pnpm validate` or another build of that package. `--skip-build` runs it
  // against a bundle you already trust, and `--verbose` streams VS Code's output.
  if (!opts.skipBuild) {
    console.log('[gate] building the extension…');
    const build = spawnSync('pnpm', ['--filter', 'textscene-inspector', 'build'], {
      cwd: REPO_ROOT,
      stdio: 'inherit',
    });
    if (build.status !== 0) throw new Error('Extension build failed');
  }
  assertExtensionBuilt();

  const binary = await resolveVscodeBinary();
  const bundle = path.join(REPO_ROOT, 'apps/textscene-vscode/dist/webview/webview.js');
  // A build between the two runs gives them different code, which the pair
  // cannot survive, so the bundle's mtime must stay unchanged.
  const bundleStamp = statSync(bundle).mtimeMs;
  const bundleSha256 = hash('sha256', readFileSync(bundle));
  const {
    workspace,
    withText,
    withoutText,
    noise,
    hotReload,
    meshEdits,
    cloth,
    energyEdit,
    shaderEdits,
    instanceEdit,
    box,
    boxHidden,
    gltfExternal,
    inGame,
    replacements,
    ribbon,
    includeEdits,
  } = prepareScenes();
  console.log(`[gate] VS Code:   ${binary}`);
  console.log(`[gate] workspace: ${workspace}`);
  console.log(`[gate] control:   blanked ${replacements} text assignment(s)`);

  // One launch each. The label fixture must paint at least INK_FLOOR ink pixels,
  // and its text-free twin exactly zero. They differ only in whether a glyph is
  // asked for, so an empty canvas fails the first. Ink counts against the flat
  // clear colour, so a canvas that paints anything else fails the second. The
  // noise run must draw a texture that one of the preview's own blob-URL workers
  // built.
  const runs = [
    { label: 'with-text', scene: withText, evalFile: BLOB_WORKER_PROBE },
    { label: 'without-text', scene: withoutText },
    {
      label: 'noise',
      scene: noise,
      evalFile: TEXTURE_WORK_READOUT,
      initScripts: [[installTextureWorkProbe, TEXTURE_WORK_STATUS_TESTID]],
    },
    // The edit run recolours the mesh on disk mid-run. The fresh run, after it, opens
    // the edited scene cold. The two canvases must match exactly: the edit changes no
    // bounds, so the camera fit agrees, and a reload that drew anything else differs.
    { label: 'hot-reload', scene: hotReload, edit: meshEdits },
    { label: 'hot-reload-fresh', scene: hotReload },
    { label: 'energy-edit', scene: cloth, edit: energyEdit },
    // The cold render of the light edit is also the starting frame for the shader edit.
    { label: 'shader-edit', scene: cloth, edit: shaderEdits },
    // Repeat the scene edit after a cold open with the new shader already on disk.
    { label: 'shader-fresh', scene: cloth, edit: instanceEdit },
    { label: 'instance-fresh', scene: cloth },
    { label: 'include-edit', scene: ribbon, edit: includeEdits },
    { label: 'include-fresh', scene: ribbon },
    { label: 'box', scene: box },
    { label: 'box-hidden', scene: boxHidden },
    { label: 'gltf-external', scene: gltfExternal },
    {
      label: 'in-game',
      scene: inGame,
      evalFile: IN_GAME_READOUT,
      settings: { 'textscene.defaultViewportMode': 'in-game' },
    },
  ];

  const reports = {};
  for (const [index, run] of runs.entries()) {
    console.log(`\n[gate] driving ${run.label}: ${path.basename(run.scene)}`);
    reports[run.label] = await driveScene({
      scene: run.scene,
      workspace,
      outDir: path.join(OUT_ROOT, run.label),
      binary,
      port: BASE_PORT + index,
      // The canvas settles on a signal (two identical readbacks), so no fixed
      // wait. The CLI's layout palette commands are skipped: each is a fuzzy
      // match that could invoke something else, and readback ink does not depend
      // on the editor width.
      settle: 0,
      preserveBuffer: true,
      prepareLayout: false,
      split: true,
      // Widening the editor area by settings rather than by palette commands:
      // the profile is throwaway, so this lands before the first paint and
      // costs no keystrokes. A wider canvas rasterises the labels larger,
      // which keeps the ink count clear of its floor.
      settings: {
        'workbench.secondarySideBar.defaultVisibility': 'hidden',
        'workbench.activityBar.location': 'hidden',
        'workbench.statusBar.visible': false,
        ...run.settings,
      },
      // Kept for failure triage: CI uploads them.
      screenshots: true,
      headed: opts.headed,
      keepOpen: 0,
      evalFile: run.evalFile,
      initScripts: run.initScripts,
      edit: run.edit,
      verbose: opts.verbose,
      log: (message) => console.log(`[gate:${run.label}] ${message}`),
    });
  }

  const gate = new GateResults();
  gate.check(
    statSync(bundle).mtimeMs === bundleStamp,
    'the webview bundle was rebuilt while the gate was running — the two scenes were ' +
      'captured from different code, so their difference is not attributable to text. ' +
      'Something else built this package concurrently (pnpm validate?); re-run alone.'
  );
  for (const run of runs) checkRun(gate, run.label, reports[run.label]);

  const workerProbe = reports['with-text'].evalResult;
  gate.check(
    workerProbe?.ok === true,
    `[with-text] a blob-URL worker did not answer inside the preview: ${brief(workerProbe)}`
  );

  const withInk = reports['with-text'].canvasReadback;
  const withoutInk = reports['without-text'].canvasReadback;

  gate.check(
    withInk.inkPixels >= INK_FLOOR,
    `[with-text] only ${withInk.inkPixels} ink pixels on a ${withInk.width}x${withInk.height} ` +
      `canvas, floor is ${INK_FLOOR} — the text did not paint`
  );
  gate.check(
    withoutInk.inkPixels === 0,
    `[without-text] ${withoutInk.inkPixels} ink pixels with every label emptied — the ink ` +
      'counted for the text scene is not attributable to text'
  );

  // The in-thread fallback draws the same pixels, so only the reply shows the worker ran.
  const noiseReport = reports.noise;
  const textureWork = noiseReport.evalResult;
  gate.check(
    textureWork?.workers > 0 && textureWork?.replies > 0,
    `[noise] no job worker answered inside the preview, so the texture built on the main ` +
      `thread: ${brief(textureWork)}`
  );
  const noiseInk = noiseReport.canvasReadback;
  gate.check(
    noiseInk.inkPixels >= NOISE_INK_FLOOR,
    `[noise] only ${noiseInk.inkPixels} ink pixels on a ${noiseInk.width}x${noiseInk.height} ` +
      `canvas, floor is ${NOISE_INK_FLOOR}: the noise texture did not draw`
  );

  const meshRun = reports['hot-reload'];
  const [recoloured, original, again] = meshRun.edits ?? [];
  checkHotReload(gate, 'hot-reload', meshRun, reports['hot-reload-fresh'], recoloured);
  checkHotReload(gate, 'mesh-restore', recoloured ?? {}, meshRun, original);
  checkHotReload(gate, 'mesh-repeat', original ?? {}, reports['hot-reload-fresh'], again);
  checkHotReload(gate, 'energy-edit', reports['energy-edit'], reports['shader-edit']);
  const [shader, instance, reset] = reports['shader-edit'].edits ?? [];
  checkHotReload(gate, 'shader-edit', reports['shader-edit'], reports['shader-fresh'], shader);
  checkHotReload(gate, 'instance-edit', shader ?? {}, reports['instance-fresh'], instance);
  checkHotReload(gate, 'instance-reset', instance ?? {}, reports['shader-fresh'], reset);
  checkHotReload(gate, 'instance-repeat', reports['shader-fresh'], reports['instance-fresh']);
  const ribbonRun = reports['include-edit'];
  const [edited, missing, restored, repeated] = ribbonRun.edits ?? [];
  checkHotReload(gate, 'include-edit', ribbonRun, reports['include-fresh'], edited);
  checkEdit(gate, 'include-missing', missing);
  checkHotReload(gate, 'include-restore', missing ?? {}, ribbonRun, restored);
  checkHotReload(gate, 'include-repeat', restored ?? {}, reports['include-fresh'], repeated);
  const boxResult = checkBox(gate, reports.box, reports['box-hidden']);
  checkGltfExternal(gate, reports['gltf-external']);
  checkInGame(gate, reports['in-game']);

  console.log('\n[gate] canvas readback');
  console.log(
    `  with-text     ${withInk.width}x${withInk.height}  ink=${withInk.inkPixels}` +
      `  opaque=${withInk.nonTransparentPixels}`
  );
  console.log(
    `  without-text  ${withoutInk.width}x${withoutInk.height}  ink=${withoutInk.inkPixels}` +
      `  opaque=${withoutInk.nonTransparentPixels}`
  );
  console.log(
    `  noise         ${noiseInk.width}x${noiseInk.height}  ink=${noiseInk.inkPixels}` +
      `  workers=${textureWork?.workers}  replies=${textureWork?.replies}`
  );
  const editedInk = recoloured?.canvasReadback;
  console.log(
    `  hot-reload    ink before=${reports['hot-reload'].canvasReadback.inkPixels}` +
      `  after=${editedInk?.inkPixels}  fresh=${reports['hot-reload-fresh'].canvasReadback.inkPixels}`
  );
  console.log(
    `  box           ${boxResult?.diffPixels} px differ from the twin` +
      `  mean=${JSON.stringify(boxResult?.colour)}  blue/red=${boxResult?.blueToRed}`
  );
  const inGameInk = reports['in-game'].canvasReadback;
  console.log(`  in-game       ${inGameInk.width}x${inGameInk.height}  ink=${inGameInk.inkPixels}`);
  for (const run of runs) {
    const webview = reports[run.label].webview;
    console.log(
      `  ${run.label.padEnd(13)} csp=${webview.cspViolations.length}` +
        `  failed-requests=${webview.failedRequests.length}` +
        `  console-errors=${webview.consoleErrors.length}` +
        `  hosts=${JSON.stringify(webview.requestHosts)}`
    );
  }

  const editReport = path.join(OUT_ROOT, 'edits.json');
  const recording = {
    passed: gate.ok,
    vscodeBuild: path.basename(path.dirname(binary)),
    node: process.version,
    cpu: cpus()[0]?.model,
    browser: reports['hot-reload'].browser,
    bundleSha256,
    edits: gate.edits,
  };
  writeFileSync(editReport, JSON.stringify(recording, null, 2) + '\n');
  console.log(`[gate] disk edit timings and fresh render comparisons in ${editReport}`);
  if (!gate.ok) {
    console.error('\n[gate] FAILED');
    for (const failure of gate.failures) console.error(`  - ${failure}`);
    console.error(`\n[gate] artifacts in ${OUT_ROOT}`);
    process.exitCode = 1;
    return;
  }
  console.log(
    '\n[gate] PASSED — a lit box draws in its material colour, glyphs and a worker-built texture paint in the real webview, offline, ' +
      'under the real CSP, mesh, light, shader and nested include edits redraw in place, a text glTF loads its files, and ' +
      'the In-game mode opens from its setting'
  );
}

await main();
