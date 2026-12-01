/** Opens one fixture in a fresh browser context, the way every web gate scenario starts. */
import {
  attachDiagnostics,
  findCanvas,
  gotoFixture,
  settleCanvas,
  VIEWPORT,
} from '../visual/previewServer.mjs';
import { recordLoadTimingWhenOn } from '../perf/loadTiming/loadTiming.mjs';

/**
 * Installs each `[script, argument]` pair before the first navigation, so a probe sees the
 * first paint, and adds `documentHeaders` to the page's response. Throws, tagged with `label`,
 * when the fixture draws no canvas.
 */
export async function openFixture(browser, baseUrl, { fixture, label, initScripts = [], documentHeaders }) {
  const context = await browser.newContext({ viewport: VIEWPORT });
  await recordLoadTimingWhenOn(context, process.env);
  if (documentHeaders) await addDocumentHeaders(context, documentHeaders);
  for (const [script, argument] of initScripts) await context.addInitScript(script, argument);
  const page = await context.newPage();
  const diagnostics = attachDiagnostics(page);
  await gotoFixture(page, baseUrl, fixture);
  const { canvas, reason } = await findCanvas(page);
  if (reason) throw new Error(`[${label}] ${fixture}: ${reason}`);
  return { context, page, canvas, diagnostics };
}

/** The settled canvas of `page` as a PNG buffer. Throws, tagged with `label`, when none settles. */
export async function shootCanvas(page, label) {
  const { canvas, reason } = await findCanvas(page);
  if (reason) throw new Error(`[${label}] ${reason}`);
  const { buffer, reason: settleReason } = await settleCanvas(page, canvas);
  if (!buffer) throw new Error(`[${label}] the canvas never settled: ${settleReason}`);
  return buffer;
}

async function addDocumentHeaders(context, headers) {
  await context.route('**/*', async (route) => {
    if (route.request().resourceType() !== 'document') return route.fallback();
    const response = await route.fetch();
    return route.fulfill({ response, headers: { ...response.headers(), ...headers } });
  });
}
