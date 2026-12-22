#!/usr/bin/env node
import './browserLog.mjs';
import { launchD3d11WarpBrowser } from '../showcase/browser.mjs';
import { BUDGET_SCENES } from '../perf/scenes.mjs';
import { previewPort, withPreviewBrowser } from '../visual/previewServer.mjs';
import { drawScene } from './drawScene.mjs';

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
        const { faults, refused } = await drawScene(browser, baseUrl, scene);
        console.log(`[d3d] ${scene.name} ${faults.length ? 'FAILED' : 'drew'} in ${Date.now() - start} ms`);
        if (faults.length) failures.push(`${scene.name}: ${faults.join(' | ')}`);
        // Chrome refuses WebGL to the origin after a few lost contexts, so no later scene can draw.
        if (refused) break;
      }
    }
  );
  if (failures.length) {
    console.error(`[d3d] ${failures.length} scene(s) failed on D3D11 WARP:\n  ${failures.join('\n  ')}`);
    process.exit(1);
  }
}

/** `--scene <name>` picks one scene. Anything else is a usage error (exit 2). */
function parseScene(argv) {
  if (argv.length === 0) return null;
  if (argv[0] === '--scene' && argv[1] && argv.length === 2) return argv[1];
  console.error(`usage: run.mjs [--scene <name>], got ${argv.join(' ')}`);
  process.exit(2);
}

/** Scenes for D3D11 paths that no budget scene draws. */
const D3D11_SCENES = [
  // A decal reads its atlas with gradients inside the cluster loop.
  { name: 'decal', file: 'unit-decal.tscn' },
  // Its ball's program needs WARP's 16 texture units, which past-16 reaches only through its fit.
  { name: 'standard-material-at-16-units', file: 'unit-standard-material-at-16-units.tscn' },
  // Its ball's program needs more than WARP's 16 texture units until it drops SSR (ADR-0126).
  {
    name: 'standard-material-past-16-units',
    file: 'unit-standard-material-past-16-units.tscn',
    expectedLog: /without SSR: .* texture units this device has/,
  },
];

/** One scene per file and window: a gesture or a per-frame write draws the programs it already drew. */
function scenesToDraw(only) {
  const seen = new Set();
  const scenes = [...BUDGET_SCENES, ...D3D11_SCENES].filter((scene) => {
    const key = `${scene.file}:${scene.inGameFrame ? 'in-game' : 'editor'}`;
    if (seen.has(key) || (only && scene.name !== only)) return false;
    seen.add(key);
    return true;
  });
  if (scenes.length > 0) return scenes;
  console.error(`[d3d] no scene named "${only}"`);
  return process.exit(2);
}

await main();
