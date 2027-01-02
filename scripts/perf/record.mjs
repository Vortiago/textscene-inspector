#!/usr/bin/env node

import { writeFile } from 'node:fs/promises';
import { recordPerformanceRun } from '../e2e/performanceRunScenario.mjs';
import { launchHostGlBrowser, launchHostVulkanBrowser } from '../showcase/browser.mjs';
import { previewPort, withPreviewBrowser } from '../visual/previewServer.mjs';
import { recordAllocations } from './frameAllocations.mjs';
import { recordUploads } from './textureUploads.mjs';
import { recordOptions } from './recordOptions.mjs';
import { recordFrameProfile } from './recordFrameProfile.mjs';

async function main() {
  let run;
  try {
    run = recordOptions(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    console.error(
      'Usage: pnpm perf:record <fixture.tscn> [--frames N [--from fixture.tscn] [--viewport WIDTHxHEIGHT] [--pixel-ratio N] [--angle vulkan|gl-egl] [--draws] [--cpu-frames] [--cpu] [--gesture name] [--in-game | --play-shaders] [--render-thread page] | --uploads [--cpu] [--render-thread page] [--jobs [--job-events] [--job-width auto|1|2|4]] | --allocations [--frames N] [--gesture name] [--play-shaders] [--render-thread page]] [--out report.json]'
    );
    process.exit(2);
  }
  const launchBrowser = run.angle === 'gl-egl' ? launchHostGlBrowser : launchHostVulkanBrowser;
  const preview = { ...previewPort('perfRecord'), launchBrowser };
  if (run.allocations || run.uploads || run.profile) {
    const record = run.profile ? recordFrameProfile : run.uploads ? recordUploads : recordAllocations;
    if (run.uploads) run.mode ??= 'off';
    const report = await withPreviewBrowser(preview, (browser, url) => record(browser, url, run));
    const json = JSON.stringify(report, null, 2);
    if (run.out) await writeFile(run.out, json + '\n');
    console.log(json);
    return;
  }
  const { issueUrl, reason } = await withPreviewBrowser(preview, (browser, url) =>
    recordPerformanceRun(browser, url, run)
  );
  if (!issueUrl) throw new Error(`expected a recorded run of ${run.fixture}, got "${reason}"`);
  console.log(new URL(issueUrl).searchParams.get('body'));
}

await main();
