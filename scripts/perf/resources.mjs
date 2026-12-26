#!/usr/bin/env node
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { openTimedFixture, resourceSummary } from '../e2e/performanceRunScenario.mjs';
import { profiledViews } from './recordFrameProfile.mjs';
import { renderThreadFlag, renderThreadOption, renderThreadParams } from './renderThread.mjs';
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
    options: { ...renderThreadFlag, out: { type: 'string' }, panel: { type: 'string' } },
  });
  if (positionals.length !== 1 || !positionals[0]) throw new Error('expected one fixture');
  if (values.out === '' || values.panel === '') throw new Error('expected a path after --out or --panel');
  if (values.out && values.panel && resolve(values.out) === resolve(values.panel))
    throw new Error('use different paths for the report and the panel image');
  const { 'render-thread': thread, ...paths } = values;
  return { fixture: positionals[0], ...paths, ...renderThreadParams(renderThreadOption(thread)) };
}

/** Wait for scene and texture loads. A live timing overlay can change on every frame. */
export async function resourceReport(browser, baseUrl, options) {
  const params = renderThreadParams(options.renderThread);
  const { context, page, diagnostics } = await openTimedFixture(browser, baseUrl, { ...options, params });
  try {
    const overlay = page.getByTestId(PERFORMANCE_TESTIDS.overlay);
    const summary = resourceSummary(overlay);
    await summary.waitFor();
    const loading = await sceneStillLoading(page);
    if (loading) throw new Error(`[${options.fixture}] ${loading}`);
    const recordings = await profiledViews(page, 2);
    const views = recordings.map(({ device, programs, resources }) => ({ device, programs, resources }));
    if (!views.length || views.some((view) => !view.resources)) throw new Error('missing resource profile');
    if (options.panel) {
      await summary.click();
      await overlay.getByText(/Live resources observed/).waitFor();
      await page.screenshot({ path: options.panel });
    }
    if (loggedErrors(diagnostics).length) throw new Error(errorReport(diagnostics));
    return { fixture: options.fixture, ...params, browser: browser.version(), views };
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
    console.error(
      'Usage: pnpm perf:resources <fixture.tscn> [--render-thread page] [--out report.json] [--panel panel.png]'
    );
    process.exit(2);
  }
  const preview = { ...previewPort('perfResources'), launchBrowser: launchHostVulkanBrowser };
  const report = await withPreviewBrowser(preview, (browser, url) => resourceReport(browser, url, options));
  const json = JSON.stringify(report, null, 2);
  if (options.out) await writeFile(options.out, json + '\n');
  console.log(json);
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) await main();
