import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { findCanvas, gotoFixture, settleCanvas } from '../visual/previewServer.mjs';

// A phone's ratio is 3 or more. The preview clamps it to 2, so 2 tells a dropped ratio from a kept one.
const DEVICE_SCALE_FACTOR = 2;

/** The Screenshot button's image size, read from the drawing buffer, on the page and in the worker. */
export async function runPixelRatioScenario(browser, baseUrl, fixture) {
  return {
    page: await capturedSize(browser, baseUrl, fixture, { renderThread: 'page' }),
    worker: await capturedSize(browser, baseUrl, fixture, {}),
  };
}

async function capturedSize(browser, baseUrl, fixture, params) {
  const context = await browser.newContext({ deviceScaleFactor: DEVICE_SCALE_FACTOR });
  try {
    const page = await context.newPage();
    await gotoFixture(page, baseUrl, fixture, undefined, params);
    const { canvas, reason } = await findCanvas(page);
    if (reason) throw new Error(`[pixel ratio] ${reason}`);
    await settleCanvas(page, canvas);
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Screenshot' }).click();
    const { width, height } = PNG.sync.read(readFileSync(await (await download).path()));
    return { width, height };
  } finally {
    await context.close();
  }
}

export function checkPixelRatio(gate, { page, worker }) {
  gate.check(
    worker.width === page.width && worker.height === page.height,
    `[pixel ratio] the render worker draws ${worker.width}x${worker.height}, the page ` +
      `${page.width}x${page.height}, at device scale ${DEVICE_SCALE_FACTOR}`
  );
}
