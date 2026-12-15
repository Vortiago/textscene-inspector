#!/usr/bin/env node
/**
 * Clicks a toolbar button through a scene's first load and reports how fast the page answered
 * (Event Timing) and how long its main thread blocked (Long Tasks), before and after the first frame.
 */

/* global window, document, addEventListener, MutationObserver */
// These globals exist only in the page the probe and the reads are serialised into.

import { writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { launchHostVulkanBrowser, readRasteriser } from '../showcase/browser.mjs';
import { fixtureUrl } from '../visual/preview/fixtureUrl.mjs';
import { previewPort, VIEWPORT, withPreviewBrowser } from '../visual/previewServer.mjs';
import { summariseResponsiveness } from './interactionLatency.mjs';

/** A toolbar button whose answer is DOM only: it opens and closes the display menu. */
const CLICKED_TESTID = 'display-menu-button';
const LOADING_SCREEN_TESTID = 'loading-screen';
/** Clicks after the first frame, so the report holds a settled answer to compare with. */
const CLICKS_AFTER_LOAD = 10;
/** Past this the run fails: a load this slow measures the machine, not the page. */
const LOAD_LIMIT_MS = 180_000;

const USAGE =
  'Usage: pnpm perf:responsiveness <fixture.tscn> [--runs N] [--interval ms] [--param key=value]... [--out report.json]';

export function responsivenessOptions(argv) {
  const [fixture, ...args] = argv;
  if (!fixture || fixture.startsWith('--')) throw new Error('expected a fixture of fixtures.ts first');
  const { values } = parseArgs({
    args,
    options: {
      runs: { type: 'string', default: '5' },
      interval: { type: 'string', default: '100' },
      param: { type: 'string', multiple: true, default: [] },
      out: { type: 'string' },
    },
  });
  const runs = Number(values.runs);
  const intervalMs = Number(values.interval);
  if (!Number.isSafeInteger(runs) || runs < 1)
    throw new Error(`expected --runs of at least 1, got ${values.runs}`);
  if (!(intervalMs > 0)) throw new Error(`expected a positive --interval in ms, got ${values.interval}`);
  const params = Object.fromEntries(values.param.map(paramEntry));
  return { fixture, runs, intervalMs, params, out: values.out };
}

function paramEntry(text) {
  const equals = text.indexOf('=');
  if (equals < 1) throw new Error(`expected --param key=value, got "${text}"`);
  return [text.slice(0, equals), text.slice(equals + 1)];
}

/** Installed before the app's scripts. Self-contained: it is serialised into the page. */
function installResponsivenessProbe({ loadingTestId }) {
  const probe = { inputs: [], events: [], longTasks: [], firstFrameMs: null };
  window.__responsivenessProbe = probe;
  addEventListener('pointerdown', (event) => probe.inputs.push(event.timeStamp), { capture: true });
  new PerformanceObserver((list) => {
    for (const { name, startTime, duration, interactionId } of list.getEntries())
      if (interactionId) probe.events.push({ name, startTime, duration, interactionId });
  }).observe({ type: 'event', durationThreshold: 16, buffered: true });
  new PerformanceObserver((list) => {
    for (const { startTime, duration } of list.getEntries()) probe.longTasks.push({ startTime, duration });
  }).observe({ type: 'longtask', buffered: true });
  let hasShownLoading = false;
  new MutationObserver(() => {
    const isLoading = document.querySelector(`[data-testid="${loadingTestId}"]`) !== null;
    if (isLoading) hasShownLoading = true;
    else if (hasShownLoading && probe.firstFrameMs === null) probe.firstFrameMs = performance.now();
  }).observe(document, { childList: true, subtree: true });
}

async function measureRun(browser, baseUrl, { fixture, intervalMs, params }) {
  const context = await browser.newContext({ viewport: VIEWPORT });
  try {
    await context.addInitScript(installResponsivenessProbe, { loadingTestId: LOADING_SCREEN_TESTID });
    const page = await context.newPage();
    await page.goto(fixtureUrl(baseUrl, fixture, params), { waitUntil: 'domcontentloaded' });
    const button = page.getByTestId(CLICKED_TESTID);
    await button.waitFor({ state: 'visible', timeout: LOAD_LIMIT_MS });
    const box = await button.boundingBox();
    if (!box) throw new Error(`expected ${CLICKED_TESTID} on screen, got no box`);
    const startedAt = Date.now();
    let clicksAfterLoad = 0;
    while (clicksAfterLoad < CLICKS_AFTER_LOAD) {
      if (Date.now() - startedAt > LOAD_LIMIT_MS)
        throw new Error(`expected a first frame within ${LOAD_LIMIT_MS} ms`);
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await page.waitForTimeout(intervalMs);
      if (await page.evaluate(() => window.__responsivenessProbe.firstFrameMs !== null)) clicksAfterLoad++;
    }
    return summariseResponsiveness(await page.evaluate(() => window.__responsivenessProbe));
  } finally {
    await context.close();
  }
}

async function main() {
  let options;
  try {
    options = responsivenessOptions(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    console.error(USAGE);
    process.exit(2);
  }
  const preview = { ...previewPort('perfResponsiveness'), launchBrowser: launchHostVulkanBrowser };
  const report = await withPreviewBrowser(preview, async (browser, baseUrl) => {
    const { renderer } = await readRasteriser(browser);
    const runs = [];
    for (let run = 0; run < options.runs; run++) runs.push(await measureRun(browser, baseUrl, options));
    const { fixture, intervalMs, params } = options;
    return { fixture, renderer, userAgent: await browser.version(), intervalMs, params, runs };
  });
  const json = JSON.stringify(report, null, 2);
  if (options.out) await writeFile(options.out, json + '\n');
  console.log(json);
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
