#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { captureOurs } from './capture-ours.mjs';
import { catalogName, comparePngs } from './diff.mjs';
import { renderReference } from './run.mjs';
import { readCapture } from './viewCapture.mjs';
import { recordedWrites } from './ourCamera.mjs';

// The short hash in godot --version cannot identify the entire pin.
const STOCK_REVISION = '7d41c59c457bd5a245092b4e7eb2d833e3b3f8c3';

function checkEngine(engine) {
  if (engine.revision !== STOCK_REVISION) throw new Error('engine.revision differs from stock Godot 4.6.3');
  const installed = execFileSync('godot', ['--version'], { encoding: 'utf8' }).trim();
  const version = engine.version.replace(/^([\d.]+)-(\w+) \((.+)\)$/, '$1.$2.$3');
  if (installed !== version + '.' + engine.revision.slice(0, 9))
    throw new Error(`engine.version differs from installed Godot (${installed})`);
}

/** Per-process target IDs and draw ordinals identify the capture only within their own process. */
function mismatch(saved, fresh) {
  for (const key of ['engine', 'fixture', 'viewport', 'camera']) {
    for (const field of Object.keys(saved[key]))
      if (!isDeepStrictEqual(saved[key][field], fresh[key][field])) return key + '.' + field;
  }
  for (const field of ['targetSize', 'internalSize', 'camera', 'correctedProjection'])
    if (!isDeepStrictEqual(saved.draw[field], fresh.draw[field])) return 'draw.' + field;
  for (const [i, node] of saved.nodes.entries()) {
    for (const field of ['path', 'local', 'global'])
      if (node[field] !== fresh.nodes[i]?.[field]) return `nodes[${i}].${field} (${node.path})`;
  }
  return null;
}

function metrics(saved, actual) {
  const delta = comparePngs(saved, actual, { report: true });
  if (delta.sizeMismatch) throw new Error(delta.sizeMismatch);
  const { changedPixels, meanChannelError, maxChannelDelta, over } = delta;
  return {
    ...delta.preview,
    changedPixels,
    mean: meanChannelError,
    max: maxChannelDelta,
    over2: over.pixels,
  };
}

/** Replay only the measured state in a new process. No host call from the saved view is dispatched. */
export async function restoreReference({ manifest, scenePath, png }) {
  checkEngine(manifest.engine);
  const { width, height, particles, debugCollisions, renderingDriver, captureNodes } = manifest.settings;
  const dir = await mkdtemp(join(tmpdir(), 'replay-'));
  try {
    const captureDir = join(dir, 'fresh');
    await renderReference({
      scene: scenePath,
      out: join(dir, 'render.png'),
      captureDir,
      captureNodes,
      width,
      height,
      mode: '3d',
      particles,
      shaderTime: manifest.settings.shaderTime,
      debugCollisions,
      renderingDriver,
      sceneCamera: manifest.camera.path !== null,
      sceneCameraPath: manifest.camera.path,
      restore: manifest,
    });
    const fresh = await readCapture(captureDir, { scene: scenePath });
    const godot = metrics(png, fresh.png);
    const field = mismatch(manifest, fresh.manifest);
    if (field) return { godot, error: `Fresh Godot differs at ${field}` };
    if (godot.changedPixels) return { godot, error: 'Fresh Godot pixels differ from the saved reference' };
    return { godot };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export async function replay(dir) {
  const saved = await readCapture(dir);
  const fixture = catalogName(saved.scenePath);
  const result = await restoreReference(saved);
  if (result.error) return { ...result, textScene: null };
  const { manifest, png } = saved;
  const { width, height, debugCollisions } = manifest.settings;
  const preview = await captureOurs({
    fixture,
    canvas: { width, height },
    recordedCamera: manifest.camera,
    shaderTime: manifest.settings.shaderTime,
    hostCalls: recordedWrites(manifest),
    showCollisions: debugCollisions,
  });
  return { ...result, textScene: metrics(png, preview) };
}

async function main([dir, ...extra]) {
  if (!dir || extra.length) throw new Error('usage: pnpm ref:replay <capture-dir>');
  const result = await replay(dir);
  console.log(JSON.stringify(result));
  if (result.error) {
    console.error(result.error + '. Check the selected poses and recapture the view.');
    process.exitCode = 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
