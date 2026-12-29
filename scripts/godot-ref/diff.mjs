#!/usr/bin/env node

import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { basename, dirname, join, relative as relativePath, resolve, sep } from 'node:path';
import { PNG } from 'pngjs';
import { tableLines } from '../compare-docs/markdownTable.mjs';
import { REPO_ROOT } from '../repoRoot.mjs';
import { assertWebBuildFresh } from '../visual/preview/webBuild.mjs';
import { compareImageData } from '../visual/imageDelta.mjs';
import { CANVAS_CAPTURE } from '../visual/preview/appContract.mjs';
import {
  IN_GAME_MODE,
  nonNegativeNumber,
  oneOf,
  particlesArg,
  PARTICLES_PROCESS_DEFAULT,
  parseCall,
  parseSet,
  renderReference,
  reportPath,
  ROOT_WINDOW_MODE,
  validateShaderTime,
} from './run.mjs';
import { captureOurs, captureOursIn, withParitySession } from './capture-ours.mjs';
import { FLATTENED_CORPUS_ROOTS } from '../corpusRoots.mjs';
import { diffViews } from './views.mjs';

const FIXTURE_DIR = join(REPO_ROOT, 'scenes', 'fixtures');
const OUT_DIR = join(import.meta.dirname, 'output');
/**
 * A leftover against Godot of at most this many levels is residue: recorded, not investigated.
 * So each result counts the pixels past it, which decide whether a difference is residue.
 */
const RESIDUE_MAX_DELTA = 2;
/** The reads of the sun's stored depth that the previewer forces with `?storedDepthRead=`. */
const STORED_DEPTH_READS = ['sampled', 'float', 'fetched'];
/** The trees the catalog lists from their own `res://` root, so a name drops the prefix. */
const FLATTENED_ROOTS = ['fixtures', ...FLATTENED_CORPUS_ROOTS].map((root) => `${root}/`);

function usage() {
  console.error(
    'Usage: pnpm ref:diff <fixture.tscn> [more.tscn ...] [--max-mean <n>] [--frame] [--keep] [--collisions] [--time <seconds> | --particles <seconds>|settle] [--mode in-game] [--set path:property=text] [--stored-depth-read sampled|float|fetched] [--table <file.md>] [--report <file.json>] [--views]\n' +
      '\n' +
      '  <fixture.tscn>   fixture filename as listed in apps/textscene-web/src/fixtures.ts,\n' +
      '                   or a path to a .tscn under scenes/\n' +
      '  --max-mean <n>   exit 1 if any scene exceeds this mean per-channel error, in /255\n' +
      '                   (default: report only)\n' +
      '  --frame          fit-the-bounds camera on BOTH sides instead of the editor orbit\n' +
      '  --keep           keep both PNGs, including fresh and live frames for failed --views checks\n' +
      '  --collisions     show collision shapes on both sides (Visible Collision Shapes), not in-game\n' +
      '  --time <s>       hold shader TIME on both sides at this instant (default 0)\n' +
      '  --particles <s>  Godot advances each emitter this many seconds before the capture (default 0).\n' +
      "                   settle: each emitter at the previewer's settled pose\n" +
      '  --mode in-game   measure the scene as the game starts it, against our In-game mode\n' +
      '  --settle         wait for both scenes to render here, before the next --set or --call\n' +
      '  --set p:prop=v   on both sides, get_node(p).set(prop, str_to_var(v)) before the capture\n' +
      "  --stored-depth-read sampled|float|fetched  force our side's read of the sun's stored depth\n" +
      '  --table <file>   also write the results as a Markdown table, one row per view or check\n' +
      '  --report <file>  record the inputs, renderer, pixel hashes and results for each view as JSON\n' +
      '  --views          a 3D scene at several sizes and camera angles. Then the frame after an\n' +
      '                   orbit (3D) or a pan, zoom and Fit (2D), and after a live resize, against\n' +
      '                   a fresh frame (any pixel fails). A 3D resize mismatch also runs in Godot.\n' +
      '                   If Godot confirms the change, a fresh GPU draw with the same sizes must\n' +
      '                   match every pixel. --keep saves the direct-open difference as well.'
  );
}

export function parseArgs(argv) {
  const args = {
    fixtures: [],
    maxMean: null,
    frame: false,
    keep: false,
    collisions: false,
    particles: PARTICLES_PROCESS_DEFAULT,
    storedDepthRead: null,
    mode: null,
    table: null,
    report: null,
    hostCalls: [],
    views: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--max-mean') {
      args.maxMean = Number(argv[++i]);
      if (!Number.isFinite(args.maxMean)) {
        throw new Error(`--max-mean needs a number, got "${argv[i]}"`);
      }
    } else if (arg === '--report') {
      args.report = reportPath(args.report, argv[++i]);
    } else if (arg === '--table') {
      args.table = argv[++i];
      if (!args.table || args.table.startsWith('--')) {
        throw new Error(`--table needs a file path, got "${argv[i]}"`);
      }
    } else if (arg === '--stored-depth-read') {
      args.storedDepthRead = oneOf('--stored-depth-read', STORED_DEPTH_READS, argv[++i]);
    } else if (arg === '--settle') {
      args.hostCalls.push({ settle: true });
    } else if (arg === '--set') {
      args.hostCalls.push(parseSet(argv[++i]));
    } else if (arg === '--call') {
      args.hostCalls.push(parseCall(argv[++i]));
    } else if (arg === '--time') {
      args.shaderTime = nonNegativeNumber('--time', argv[++i]);
    } else if (arg === '--particles') {
      args.particles = particlesArg(argv[++i]);
    } else if (arg === '--mode') {
      args.mode = oneOf('--mode', [IN_GAME_MODE], argv[++i]);
    } else if (arg === '--frame') args.frame = true;
    else if (arg === '--keep') args.keep = true;
    else if (arg === '--collisions') args.collisions = true;
    else if (arg === '--views') args.views = true;
    else if (arg.startsWith('--')) throw new Error(`unknown flag: ${arg}`);
    else args.fixtures.push(arg);
  }
  validateShaderTime(args, argv.includes('--particles'));
  if (args.report && args.table && resolve(args.report) === resolve(args.table)) {
    throw new Error('--report and --table need different paths');
  }
  if (args.collisions && args.mode === IN_GAME_MODE) {
    throw new Error(`--collisions cannot take --mode ${IN_GAME_MODE}: our In-game mode draws no debug hint`);
  }
  // Each view places its own camera, and the fresh-frame checks orbit the editor camera.
  if (args.views && (args.frame || args.mode === IN_GAME_MODE)) {
    throw new Error(
      `--views cannot take ${args.frame ? '--frame' : `--mode ${IN_GAME_MODE}`}: each view places its own camera`
    );
  }
  return args;
}

/**
 * Accepts a path on disk or a catalog name and produces both: `ref:godot` wants
 * the path, `ref:ours` the name. The catalog names a scene under `scenes/fixtures/` or a
 * flattened corpus root (`scenes/ld58/`, `scenes/isometric/`) from that root, and keeps any
 * other subtree as a relative path (`demos/3d/truck_town/town/town_scene.tscn`).
 */
export function resolveFixture(input) {
  const name = basename(input);
  if (!name.endsWith('.tscn')) throw new Error(`not a .tscn: ${input}`);
  const scenePath = input.includes('/') ? resolve(REPO_ROOT, input) : join(FIXTURE_DIR, name);
  if (!existsSync(scenePath)) throw new Error(`no such scene: ${scenePath}`);
  const fixtureName = catalogName(scenePath);
  return { scenePath, fixtureName, label: labelFor(scenePath) };
}

/**
 * What a run's PNGs are named after: the path under `scenes/`, not the basename, since two projects
 * in one sweep can both hold a `settings_menu.tscn`. A corpus keeps its folder, since the catalog
 * flattens it beside the fixtures, which alone drop theirs.
 */
function labelFor(scenePath) {
  return pathWithinScenes(scenePath)
    .replace(/^fixtures\//, '')
    .replace(/\.tscn$/, '')
    .split('/')
    .join('-');
}

/** The `?fixture=` value the web catalog lists for a scene on disk. */
export function catalogName(scenePath) {
  const withinScenes = pathWithinScenes(scenePath);
  const projectRoot = FLATTENED_ROOTS.find((root) => withinScenes.startsWith(root));
  return projectRoot ? withinScenes.slice(projectRoot.length) : withinScenes;
}

function pathWithinScenes(scenePath) {
  const relative = relativePath(REPO_ROOT, scenePath).split(sep).join('/');
  if (!relative.startsWith('scenes/')) throw new Error(`scene is outside scenes/: ${scenePath}`);
  return relative.slice('scenes/'.length);
}

/** The golden gate's channel deltas. Reports keep a pixel hash in place of the diff image. */
export function comparePngs(godotBuffer, oursBuffer, { report = false } = {}) {
  const preview = PNG.sync.read(oursBuffer);
  const result = compareFrames(PNG.sync.read(godotBuffer), preview, { diff: !report });
  if (report && !result.sizeMismatch) result.preview = frameIdentity(preview);
  return result;
}

function compareFrames(reference, preview, { peak = false, diff = true } = {}) {
  const result = compareImageData(reference, preview, { diff, overDelta: RESIDUE_MAX_DELTA, peak });
  if (result.sizeMismatch) {
    const { expected, actual } = result.sizeMismatch;
    return {
      sizeMismatch:
        `godot ${expected.width}x${expected.height} vs ` + `ours ${actual.width}x${actual.height}`,
    };
  }
  return result;
}

function frameIdentity({ width, height, data }) {
  return { width, height, rgbaSha256: createHash('sha256').update(data).digest('hex') };
}

export async function keepMismatch(label, { check, fresh, live, diff }, outDir = OUT_DIR) {
  const path = join(outDir, `${label}@${check.replaceAll(' ', '-')}`);
  await writeFile(`${path}.fresh.png`, fresh);
  await writeFile(`${path}.live.png`, live);
  if (diff) await writeFile(`${path}.diff.png`, PNG.sync.write(diff));
}

/**
 * One scene through both renderers. `run.mjs` picks 2D or 3D from the scene root
 * and our side captures the mode it reports. The renderer and the capture are
 * injected, so the pairing is testable without Godot or a browser.
 */
export async function diffOne(
  { scenePath, fixtureName, label },
  {
    frame,
    keep,
    report,
    collisions = false,
    particles = PARTICLES_PROCESS_DEFAULT,
    shaderTime,
    mode: pickedMode = null,
    hostCalls = [],
    storedDepthRead = null,
    canvas = CANVAS_CAPTURE,
    priorSizes,
    camera = null,
  },
  { render = renderReference, capture = captureOurs, outDir = OUT_DIR, onFrames } = {}
) {
  const renderAs = async (renderMode) => ({
    rootWindow: renderMode === ROOT_WINDOW_MODE,
    ...(await render({
      scene: scenePath,
      out: join(outDir, `${label}.godot.png`),
      // The game fills the window its project sets, so it takes no canvas size.
      ...(renderMode === IN_GAME_MODE ? {} : canvas),
      ...(priorSizes && { priorSizes }),
      camera,
      frame,
      mode: renderMode,
      debugCollisions: collisions,
      particles,
      shaderTime,
      hostCalls,
    })),
  });
  // `run.mjs` refuses a root-window-only viewport setting in the nested arm and
  // names the arm that can answer it, so the scene is retried there.
  const {
    out: godotOut,
    mode,
    renderer,
    warnings,
    rootWindow,
  } = await renderAs(pickedMode ?? 'auto').catch((error) => {
    if (!error?.rootOnlyDrift) throw error;
    return renderAs(ROOT_WINDOW_MODE);
  });
  const godotBuffer = await readFile(godotOut);

  // The reference sizes the capture: the rect our 2D stage lays out at 1:1, or the window In-game fills.
  const canvas2D = mode === '2d';
  const reference = PNG.sync.read(godotBuffer);
  const referenceFrame = { width: reference.width, height: reference.height };
  const oursBuffer = await capture({
    fixture: fixtureName,
    frame,
    canvas,
    camera,
    canvas2D,
    canvas2DFrame: canvas2D ? referenceFrame : null,
    // The root window's `clip_rect` is the project rect, so the stage shows that rect alone.
    stageFitsFrame: rootWindow,
    inGameFrame: pickedMode === IN_GAME_MODE ? referenceFrame : null,
    showCollisions: collisions,
    shaderTime,
    storedDepthRead,
    hostCalls,
  });
  if (keep) await writeFile(join(outDir, `${label}.ours.png`), oursBuffer);

  const preview = PNG.sync.read(oursBuffer);
  onFrames?.({ reference, preview });
  // A sweep keeps its rows until the end. Release the full-resolution image after this comparison.
  const { diff, ...result } = compareFrames(reference, preview, { peak: Boolean(report) });
  if (result.changedPixels > 0) {
    result.diffPath = join(outDir, `${label}.diff.png`);
    await writeFile(result.diffPath, PNG.sync.write(diff));
  }
  if (report) {
    Object.assign(result, {
      fixture: fixtureName,
      renderer,
      warnings,
      rootWindow,
      canvas,
      priorSizes,
      camera,
      godot: frameIdentity(reference),
      preview: frameIdentity(preview),
    });
  }
  return { label, mode, ...result };
}

/** Keep a failed scene in the report so a sweep can measure the remaining scenes. */
async function diffTarget(target, args, deps) {
  try {
    return args.views ? await diffViews(target, args, deps) : [await diffOne(target, args, deps)];
  } catch (error) {
    return [{ label: target.label, failed: error.message.split('\n')[0] }];
  }
}

/** Each capture has its own context. A browser crash only ends the current scene's session. */
export async function diffAll(targets, args, { session = withParitySession, checkBuild, ...deps } = {}) {
  const results = [];
  let index = 0;
  while (index < targets.length) {
    await session(async (browser, baseUrl) => {
      const run = {
        session: (work) => work(browser, baseUrl),
        capture: (capture) => captureOursIn(browser, baseUrl, capture),
        ...deps,
      };
      do {
        checkBuild?.();
        const rows = await diffTarget(targets[index++], args, run);
        for (const row of rows) {
          if (args.report) row.browser = browser.version();
          console.log(formatResult(row));
          results.push(row);
        }
      } while (index < targets.length && browser.isConnected());
    });
  }
  if (args.report) {
    const capture = { ...args, report: undefined, table: undefined, keep: undefined };
    const rows = results.map((row) => ({ ...row, diffPath: undefined }));
    await writeFile(
      resolve(args.report),
      JSON.stringify({ capture, overDelta: RESIDUE_MAX_DELTA, rows }, null, 2) + '\n'
    );
  }
  return results;
}

/** Whether a fresh-frame row found a pixel the fresh frame does not have. */
export function isStale({ freshFrame }) {
  return freshFrame !== undefined && (freshFrame.sizeMismatch !== undefined || freshFrame.changedPixels > 0);
}

/**
 * One result line. `changed` saturates between two renderers, so it locates a
 * difference. `max` bounds the damage from one pixel. `mean` |Δ| per channel is
 * the parity statistic, the only one that moves with a difference's size.
 */
function formatResult(result) {
  const label = result.label.padEnd(28);
  if (result.failed) return `${label} FAILED         ${result.failed}`;
  if (result.freshFrame) return `${label} ${freshFrameText(result.freshFrame)}`;
  if (result.sizeMismatch) return `${label} SIZE MISMATCH  ${result.sizeMismatch}`;
  const changed = `${result.changedPct.toFixed(3)}%`;
  return (
    `${label} changed ${changed.padStart(8)}  ` +
    `(${result.changedPixels} px of ${result.width}x${result.height})  ` +
    `max ${String(result.maxChannelDelta).padStart(3)}/255  ` +
    `mean ${result.meanChannelError.toFixed(3)}/255  ` +
    `over ${RESIDUE_MAX_DELTA}/255 ${result.over.pixels} px${result.over.bounds ? ` at ${placeOf(result.over.bounds)}` : ''}` +
    (result.diffPath ? `  ${result.diffPath}` : '')
  );
}

function freshFrameText({ changedPixels, sizeMismatch, resize }) {
  if (sizeMismatch) return `STALE: ${sizeMismatch}`;
  const reference = resize ? 'a fresh draw with the same sizes' : 'a fresh frame';
  const result =
    changedPixels > 0 ? `STALE: ${changedPixels} px differ from ${reference}` : `identical to ${reference}`;
  if (!resize) return result;
  return (
    `${result}. Direct open differs by ${resize.directPixels} px in the preview ` +
    `and ${resize.godotPixels} px in Godot`
  );
}

/** The inclusive pixel rectangle `bounds`, as its top-left and bottom-right corners. */
function placeOf({ left, top, right, bottom }) {
  return `(${left},${top}) to (${right},${bottom})`;
}

/** A Markdown table, one row per view or check: a row with no numbers says why in its second cell. */
export function residueTable(results) {
  const header = [
    'Scene',
    'Changed px',
    'Max /255',
    'Mean /255',
    `Px over ${RESIDUE_MAX_DELTA}/255`,
    'Where',
  ];
  const rows = results.map((result) => [`\`${result.label}\``, ...residueCells(result)]);
  return [...tableLines(header, rows), ''].join('\n');
}

function residueCells(result) {
  if (result.failed) return [`failed: ${result.failed}`, '', '', '', ''];
  if (result.sizeMismatch) return [`size mismatch: ${result.sizeMismatch}`, '', '', '', ''];
  if (result.freshFrame) return [freshFrameText(result.freshFrame), '', '', '', ''];
  const { changedPixels, maxChannelDelta, meanChannelError, over } = result;
  const place = over.bounds ? placeOf(over.bounds) : '';
  return [changedPixels, maxChannelDelta, meanChannelError.toFixed(3), over.pixels, place];
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.fixtures.length === 0) {
    usage();
    process.exit(2);
  }
  await mkdir(OUT_DIR, { recursive: true });
  // Before the sweep: a table that cannot be written must not cost the renders of every scene.
  if (args.table) await mkdir(dirname(resolve(args.table)), { recursive: true });
  if (args.report) await mkdir(dirname(resolve(args.report)), { recursive: true });

  const results = await diffAll(args.fixtures.map(resolveFixture), args, { checkBuild: assertWebBuildFresh });
  if (args.table) await writeFile(args.table, residueTable(results));

  // No number is worse than a large one, and a stale frame is a defect: without --max-mean only those exit 1.
  const isDefect = (r) => r.failed || isStale(r);
  const over = results.filter(
    (r) => isDefect(r) || r.sizeMismatch || (args.maxMean !== null && r.meanChannelError > args.maxMean)
  );
  if (over.length === 0) return;
  if (args.maxMean === null && !over.some(isDefect)) return;
  const bound = args.maxMean === null ? '' : ` or over --max-mean ${args.maxMean}/255`;
  console.error(`\n${over.length} row(s) unmeasured, stale${bound}: ` + over.map((r) => r.label).join(', '));
  process.exit(1);
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
