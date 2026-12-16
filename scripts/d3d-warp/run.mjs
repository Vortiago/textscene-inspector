#!/usr/bin/env node
import './browserLog.mjs';
import { launchD3d11WarpBrowser } from '../showcase/browser.mjs';
import { BUDGET_SCENES } from '../perf/scenes.mjs';
import {
  createCaptureContext,
  openScene,
  previewPort,
  sceneStillLoading,
  withPreviewBrowser,
} from '../visual/previewServer.mjs';
import { driverFaults } from './driverFaults.mjs';

/** Long enough for a lost context to reach the page after the first frames of every program. */
const DRAW_MS = 5000;

async function main() {
  const only = parseScene(process.argv.slice(2));
  const scenes = scenesToDraw(only);
  const failures = [];
  await withPreviewBrowser(
    { ...previewPort('d3dWarp'), launchBrowser: launchD3d11WarpBrowser },
    async (browser, baseUrl) => {
      for (const scene of scenes) {
        const start = Date.now();
        console.log(`[d3d] opening ${scene.name}`);
        const faults = await drawScene(browser, baseUrl, scene);
        console.log(`[d3d] ${scene.name} ${faults.length ? 'FAILED' : 'drew'} in ${Date.now() - start} ms`);
        if (faults.length) failures.push(`${scene.name}: ${faults.join(' | ')}`);
        // Chrome refuses WebGL to the origin after a few lost contexts, so no later scene can draw.
        if (faults.some((fault) => /context could not be created/.test(fault))) break;
      }
    }
  );
  if (failures.length) {
    console.error(`[d3d] ${failures.length} scene(s) failed on D3D11 WARP:\n  ${failures.join('\n  ')}`);
    process.exit(1);
  }
}

/** `--scene <name>` picks one budget scene. Anything else is a usage error (exit 2). */
function parseScene(argv) {
  if (argv.length === 0) return null;
  if (argv[0] === '--scene' && argv[1] && argv.length === 2) return argv[1];
  console.error(`usage: run.mjs [--scene <name>], got ${argv.join(' ')}`);
  process.exit(2);
}

/** One scene per file and window: a gesture or a per-frame write draws the programs it already drew. */
function scenesToDraw(only) {
  const seen = new Set();
  const scenes = BUDGET_SCENES.filter((scene) => {
    const key = `${scene.file}:${scene.inGameFrame ? 'in-game' : 'editor'}`;
    if (seen.has(key) || (only && scene.name !== only)) return false;
    seen.add(key);
    return true;
  });
  if (scenes.length > 0) return scenes;
  console.error(`[d3d] no budget scene named "${only}"`);
  return process.exit(2);
}

/** Opens `scene` in a fresh window, prints its console, and answers the faults it logged. */
async function drawScene(browser, baseUrl, scene) {
  const context = await createCaptureContext(browser, {
    frameOnOpen: !scene.inGameFrame,
    inGameFrame: scene.inGameFrame ?? null,
  });
  const lines = [];
  try {
    const page = await context.newPage();
    const report = (line) => {
      lines.push(line);
      console.log(`[d3d]   ${scene.name} ${line.slice(0, 2000)}`);
    };
    page.on('console', (message) => {
      if (message.type() === 'debug') return;
      report(`${message.type()}: ${message.text()}`);
    });
    page.on('pageerror', (error) => report(`pageerror: ${error}`));
    page.on('crash', () => report('Context Lost: the page crashed'));
    const { target, reason } = await openScene(page, baseUrl, scene.file);
    if (!target) lines.push(`not drawn: ${reason}`);
    else {
      const loading = await sceneStillLoading(page);
      if (loading) lines.push(`not drawn: ${loading}`);
      else await page.waitForTimeout(DRAW_MS);
    }
  } finally {
    await context.close();
  }
  return driverFaults(lines);
}

await main();
