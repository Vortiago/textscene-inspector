/** Opens one fixture in a fresh browser context, the way every web gate scenario starts. */
import {
  attachDiagnostics,
  findCanvas,
  gotoFixture,
  settleCanvas,
  targetShooter,
  viewStillDrawing,
  VIEWPORT,
  windowForCanvas,
} from '../visual/previewServer.mjs';
import { recordLoadTimingWhenOn } from '../perf/loadTiming/loadTiming.mjs';
import { callSource, runFirstInWorkers } from './runFirstInWorkers.mjs';
import { awaitWorkerAnswer, observeWorkerFrames, workerFrameGate } from '../visual/preview/workerFrames.mjs';

// Leave a 480×270 canvas beside the source pane and splitter, above the 768px compact layout limit.
export const SMALL_DESKTOP_WINDOW = windowForCanvas({ width: 480 + 320 + 4, height: 270 });

/** @canonical Switch fixtures through the scene picker without reloading the preview */
export async function switchFixture(page, file) {
  await page.keyboard.press('Control+K');
  const palette = page.getByRole('dialog', { name: 'Open or switch scene' });
  await palette.getByLabel('Filter built-in scenes').fill(file);
  // Filtering by main.tscn can also show every nested main.tscn.
  const scene = palette.getByRole('tree').getByTitle(file, { exact: true });
  const count = await scene.count();
  if (count !== 1)
    throw new Error(
      `[${file}] expected one exact picker entry, found ${count}. Check the full path in the scene title.`
    );
  // The app writes the opened scene into the URL with no navigation.
  await scene.click();
  await page.waitForURL((url) => url.searchParams.get('fixture') === file);
}

/** Runs the init scripts before the first navigation, and the worker scripts first in each page worker. */
export async function openFixture(
  browser,
  baseUrl,
  {
    fixture,
    label,
    initScripts = [],
    workerScripts = [],
    viewport = VIEWPORT,
    deviceScaleFactor,
    documentHeaders,
    params = {},
    beforeNavigation,
    onLoadEvent,
  }
) {
  const context = await browser.newContext({ viewport, deviceScaleFactor });
  await recordLoadTimingWhenOn(context, process.env, console.log, onLoadEvent);
  await observeWorkerFrames(context);
  if (documentHeaders) await addDocumentHeaders(context, documentHeaders);
  for (const [script, argument] of initScripts) await context.addInitScript(script, argument);
  if (workerScripts.length > 0) await context.addInitScript(runFirstInWorkers, workerScripts.map(callSource));
  const page = await context.newPage();
  const diagnostics = attachDiagnostics(page);
  try {
    if (beforeNavigation) await beforeNavigation(page);
    await gotoFixture(page, baseUrl, fixture, undefined, params);
    const { canvas, reason } = await findCanvas(page);
    if (reason) throw new Error(`[${label}] ${fixture}: ${reason}`);
    return { context, page, canvas, diagnostics };
  } catch (error) {
    await context.close();
    throw error;
  }
}

/** The settled canvas of `page` as a PNG buffer. Throws, tagged with `label`, when none settles. */
export async function shootCanvas(page, label) {
  const { canvas, reason } = await findCanvas(page);
  if (reason) throw new Error(`[${label}] ${reason}`);
  const { buffer, reason: settleReason } = await settleCanvas(page, canvas);
  if (!buffer) throw new Error(`[${label}] the canvas never settled: ${settleReason}`);
  return buffer;
}

// A software fog draw can take longer than the gap. Two screenshots can then show the same frame.
/** @canonical Sample a canvas twice across a playback interval and a worker frame */
export async function playbackShots(page, label, gapMs) {
  const { canvas, reason } = await findCanvas(page);
  if (reason) throw new Error(`${label}: ${reason}`);
  const shooter = targetShooter(canvas);
  const frames = workerFrameGate(page);
  await awaitWorkerAnswer(page);
  const first = await shooter.shoot();
  await frames.markShot();
  await page.waitForTimeout(gapMs);
  await frames.awaitFrames();
  return [first, await shooter.shoot()];
}

// A camera eased by a key or a wheel moves for about 10 frames, each under this.
const STILL_SHOT_INTERVAL_MS = 100;
const STILL_SHOT_ATTEMPTS = 30;

/** A shot of `canvas` once it holds still: a worker draws a change later, and an eased camera moves on. */
export async function shootStill(page, canvas) {
  const reason = await viewStillDrawing(page);
  if (reason) throw new Error(`the view never drew the last change: ${reason}`);
  let previous = await canvas.screenshot();
  for (let attempt = 0; attempt < STILL_SHOT_ATTEMPTS; attempt++) {
    await page.waitForTimeout(STILL_SHOT_INTERVAL_MS);
    const shot = await canvas.screenshot();
    if (shot.equals(previous)) return shot;
    previous = shot;
  }
  throw new Error(`the view still moved after ${STILL_SHOT_ATTEMPTS} shots`);
}

async function addDocumentHeaders(context, headers) {
  await context.route('**/*', async (route) => {
    if (route.request().resourceType() !== 'document') return route.fallback();
    const response = await route.fetch();
    return route.fulfill({ response, headers: { ...response.headers(), ...headers } });
  });
}
