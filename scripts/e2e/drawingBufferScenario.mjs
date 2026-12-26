import {
  afterDraw,
  countsForView,
  countsOn,
  drawingBufferProblem,
  watchDrawingBuffer,
} from '../visual/preview/webglContexts.mjs';
import { viewStillOpening } from '../visual/previewServer.mjs';
import { checkDiagnostics } from './diagnostics.mjs';
import { openFixture, SMALL_DESKTOP_WINDOW } from './openFixture.mjs';
import { SWITCH_FIXTURE, viewButton } from './modeSwitchScenario.mjs';

async function drawViews(browser, baseUrl, thread) {
  const probe = [[watchDrawingBuffer, undefined]];
  const { context, page, diagnostics } = await openFixture(browser, baseUrl, {
    fixture: SWITCH_FIXTURE,
    viewport: SMALL_DESKTOP_WINDOW,
    label: `drawing buffer, ${thread}`,
    initScripts: probe,
    workerScripts: probe,
    params: thread === 'page' ? { renderThread: 'page' } : {},
  });
  const views = {};
  let previous;
  try {
    for (const mode of ['3D', '2D', 'In-game']) {
      const button = viewButton(page, mode);
      if (mode !== '3D') await button.click();
      const loading = await viewStillOpening(page);
      if (loading) throw new Error(`[${mode}] ${loading}`);
      if ((await button.getAttribute('aria-pressed')) !== 'true') {
        throw new Error(`[drawing buffer, ${thread}] expected the ${mode} view to open`);
      }
      const opened = await countsOn(page, thread);
      const settled = await afterDraw(page, thread, opened);
      views[mode] = countsForView(previous, opened, settled);
      previous = settled;
    }
    return { diagnostics, views };
  } finally {
    await context.close();
  }
}

export async function runDrawingBufferScenario(browser, baseUrl) {
  return {
    page: await drawViews(browser, baseUrl, 'page'),
    worker: await drawViews(browser, baseUrl, 'worker'),
  };
}

export function checkDrawingBuffer(gate, results) {
  for (const [thread, { diagnostics, views }] of Object.entries(results)) {
    const label = `[drawing buffer, ${thread}]`;
    for (const [mode, counts] of Object.entries(views)) {
      const problem = drawingBufferProblem(counts);
      gate.check(!problem, `${label} ${mode} ${problem}`);
    }
    checkDiagnostics(gate, label, diagnostics);
  }
}
