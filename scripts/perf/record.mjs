#!/usr/bin/env node
/**
 * Records one fixture's Performance-panel run, as its Record run button does, on the host GPU, and
 * prints the step and function tables of the issue its Send to GitHub offers.
 *
 * @example
 *   pnpm perf:record unit-box-mesh.tscn
 *   pnpm perf:record dungeon.tscn --canvas-item translated
 */

import { recordPerformanceRun } from '../e2e/performanceRunScenario.mjs';
import { launchHostVulkanBrowser } from '../showcase/browser.mjs';
import { previewPort, withPreviewBrowser } from '../visual/previewServer.mjs';

function parseArgs(argv) {
  const [fixture, ...rest] = argv;
  if (!fixture || fixture.startsWith('--')) throw new Error('expected a fixture of fixtures.ts first');
  const params = {};
  for (let i = 0; i < rest.length; i += 2) {
    if (rest[i] !== '--canvas-item') throw new Error(`expected --canvas-item, got ${rest[i]}`);
    params.canvasItem = rest[i + 1];
  }
  return { fixture, params };
}

async function main() {
  let run;
  try {
    run = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(`${error.message}\nUsage: pnpm perf:record <fixture.tscn> [--canvas-item translated]`);
    process.exit(2);
  }
  const { issueUrl, reason } = await withPreviewBrowser(
    { ...previewPort('perf'), launchBrowser: launchHostVulkanBrowser },
    (browser, baseUrl) => recordPerformanceRun(browser, baseUrl, run)
  );
  if (!issueUrl) throw new Error(`expected a recorded run of ${run.fixture}, got "${reason}"`);
  console.log(new URL(issueUrl).searchParams.get('body'));
}

await main();
