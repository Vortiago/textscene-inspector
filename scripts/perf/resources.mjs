#!/usr/bin/env node
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { openTimedFixture, RECORD_TIMEOUT_MS, resourceSummary } from '../e2e/performanceRunScenario.mjs';
import { launchHostVulkanBrowser } from '../showcase/browser.mjs';
import { PERFORMANCE_TESTIDS } from '../visual/preview/appContract.mjs';
import {
  errorReport,
  loggedErrors,
  previewPort,
  sceneStillLoading,
  withPreviewBrowser,
} from '../visual/previewServer.mjs';

export function resourceOptions(args) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { out: { type: 'string' }, panel: { type: 'string' } },
  });
  if (positionals.length !== 1 || !positionals[0]) throw new Error('expected one fixture');
  if (values.out === '' || values.panel === '') throw new Error('expected a path after --out or --panel');
  if (values.out && values.panel && resolve(values.out) === resolve(values.panel))
    throw new Error('use different paths for the report and the panel image');
  return { fixture: positionals[0], ...values };
}

// A stopped renderer may never resolve the recording. Keep the deadline outside the page.
async function profiledViews(page) {
  let timer;
  try {
    const deadline = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('Timed out recording render resources')), RECORD_TIMEOUT_MS);
    });
    const result = page.evaluate(async () => {
      const recordings = await globalThis.textscene.profile({ frames: 2 });
      return recordings.map(({ device, programs, resources }) => ({ device, programs, resources }));
    });
    return await Promise.race([result, deadline]);
  } finally {
    clearTimeout(timer);
  }
}

/** Wait for scene and texture loads. A live timing overlay can change on every frame. */
export async function resourceReport(browser, baseUrl, options) {
  const { context, page, diagnostics } = await openTimedFixture(browser, baseUrl, options);
  try {
    const overlay = page.getByTestId(PERFORMANCE_TESTIDS.overlay);
    const summary = resourceSummary(overlay);
    await summary.waitFor();
    const loading = await sceneStillLoading(page);
    if (loading) throw new Error(`[${options.fixture}] ${loading}`);
    const views = await profiledViews(page);
    if (!views.length || views.some((view) => !view.resources)) throw new Error('missing resource profile');
    if (options.panel) {
      await summary.click();
      await overlay.getByText(/Live resources observed/).waitFor();
      await page.screenshot({ path: options.panel });
    }
    if (loggedErrors(diagnostics).length) throw new Error(errorReport(diagnostics));
    return { fixture: options.fixture, browser: browser.version(), views };
  } finally {
    await context.close();
  }
}

async function main() {
  let options;
  try {
    options = resourceOptions(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    console.error('Usage: pnpm perf:resources <fixture.tscn> [--out report.json] [--panel panel.png]');
    process.exit(2);
  }
  const preview = { ...previewPort('perfResources'), launchBrowser: launchHostVulkanBrowser };
  const report = await withPreviewBrowser(preview, (browser, url) => resourceReport(browser, url, options));
  const json = JSON.stringify(report, null, 2);
  if (options.out) await writeFile(options.out, json + '\n');
  console.log(json);
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) await main();
