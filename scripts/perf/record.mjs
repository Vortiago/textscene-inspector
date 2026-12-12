#!/usr/bin/env node

import { recordPerformanceRun } from '../e2e/performanceRunScenario.mjs';
import { launchHostVulkanBrowser } from '../showcase/browser.mjs';
import { previewPort, withPreviewBrowser } from '../visual/previewServer.mjs';

function parseArgs(argv) {
  const [fixture, ...rest] = argv;
  if (!fixture || fixture.startsWith('--')) throw new Error('expected a fixture of fixtures.ts first');
  if (rest.length > 0) throw new Error(`expected only the fixture, got ${rest.join(' ')}`);
  return { fixture };
}

async function main() {
  let run;
  try {
    run = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(`${error.message}\nUsage: pnpm perf:record <fixture.tscn>`);
    process.exit(2);
  }
  const { issueUrl, reason } = await withPreviewBrowser(
    { ...previewPort('perfRecord'), launchBrowser: launchHostVulkanBrowser },
    (browser, baseUrl) => recordPerformanceRun(browser, baseUrl, run)
  );
  if (!issueUrl) throw new Error(`expected a recorded run of ${run.fixture}, got "${reason}"`);
  console.log(new URL(issueUrl).searchParams.get('body'));
}

await main();
