/** Opens one fixture in a fresh browser context, the way every web gate scenario starts. */
import {
  assertOpenedFixture,
  attachDiagnostics,
  findCanvas,
  gotoFixture,
  settleCanvas,
  viewStillDrawing,
  VIEWPORT,
  windowForCanvas,
} from '../visual/previewServer.mjs';
import { recordLoadTimingWhenOn } from '../perf/loadTiming/loadTiming.mjs';
import { callSource, runFirstInWorkers } from './runFirstInWorkers.mjs';
import { installWorkerFrameCount } from '../visual/preview/workerFrames.mjs';

// Leave a 480×270 canvas beside the source pane and splitter, above the 768px compact layout limit.
export const SMALL_DESKTOP_WINDOW = windowForCanvas({ width: 480 + 320 + 4, height: 270 });

/** Open a second fixture in the same preview so the first scene's GPU programs stay in the run. */
export async function switchFixture(page, file) {
  await page.keyboard.press('Control+K');
  const palette = page.getByRole('dialog', { name: 'Open or switch scene' });
  await palette.getByLabel('Filter built-in scenes').fill(file);
  // Folders carry aria-expanded. Only a scene button carries aria-current.
  const scenes = palette.getByRole('tree').locator('button[aria-current]');
  const count = await scenes.count();
  if (!count)
    throw new Error(
      `[${file}] absent from the picker. Run pnpm generate:fixtures for a new scene or open it directly.`
    );
  if (count > 1)
    throw new Error(`[${file}] matched ${count} scenes. Use the full path of a scene listed in the picker.`);
  // The app writes the opened scene into the URL with no navigation.
  const previous = new URL(page.url()).searchParams.get('fixture');
  const current = (await scenes.getAttribute('aria-current')) === 'true';
  await scenes.click();
  if (!current) await page.waitForURL((url) => url.searchParams.get('fixture') !== previous);
  assertOpenedFixture(page, file);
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
  await installWorkerFrameCount(context);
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
