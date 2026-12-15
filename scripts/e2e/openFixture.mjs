/** Opens one fixture in a fresh browser context, the way every web gate scenario starts. */
import {
  attachDiagnostics,
  findCanvas,
  gotoFixture,
  settleCanvas,
  viewStillDrawing,
  VIEWPORT,
} from '../visual/previewServer.mjs';
import { recordLoadTimingWhenOn } from '../perf/loadTiming/loadTiming.mjs';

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
    documentHeaders,
    params = {},
    beforeNavigation,
  }
) {
  const context = await browser.newContext({ viewport });
  await recordLoadTimingWhenOn(context, process.env);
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

const callSource = ([script, argument]) => `(${script})(${JSON.stringify(argument)});`;

/** Runs `sources` first in each page worker: Playwright evaluates in a worker only once it has started. */
function runFirstInWorkers(sources) {
  const scriptUrl = (text) => URL.createObjectURL(new Blob([text], { type: 'text/javascript' }));
  const first = scriptUrl(sources.join('\n'));
  const NativeWorker = globalThis.Worker;
  globalThis.Worker = class PrefixedWorker extends NativeWorker {
    constructor(url, options) {
      const own = JSON.stringify(new URL(url, globalThis.location.href).href);
      // Static imports, not `await import`: a module worker drops messages until its module has run.
      const load =
        options?.type === 'module'
          ? `import ${JSON.stringify(first)};\nimport ${own};`
          : `importScripts(${JSON.stringify(first)}, ${own});`;
      super(scriptUrl(load), options);
    }
  };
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
