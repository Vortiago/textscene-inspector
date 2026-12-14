import { hash } from 'node:crypto';
import { openFixture, shootCanvas } from '../e2e/openFixture.mjs';
import { readRasteriser } from '../showcase/browser.mjs';
import { errorReport, loggedErrors } from '../visual/previewServer.mjs';

/** @canonical Measure an isolated preview against its settled opening image and device */
export async function recordPreview(browser, baseUrl, options, measure) {
  const device = await readRasteriser(browser);
  const preview = await openFixture(browser, baseUrl, options);
  const { context, page, diagnostics, canvas } = preview;
  try {
    const opening = await shootCanvas(page, options.label);
    const size = await canvas.evaluate(({ width, height }) => ({ width, height }));
    const data = await measure(preview);
    if (loggedErrors(diagnostics).length) throw new Error(errorReport(diagnostics));
    return {
      fixture: options.fixture,
      browser: browser.version(),
      device,
      viewport: page.viewportSize(),
      canvas: size,
      sha256: hash('sha256', opening),
      ...data,
    };
  } finally {
    await context.close();
  }
}
