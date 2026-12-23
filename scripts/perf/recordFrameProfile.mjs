import { flipDisplayToggle } from '../e2e/displayMenu.mjs';
import { IN_GAME_BUTTON } from '../e2e/inGameScenario.mjs';
import { openTimedFixture, RECORD_TIMEOUT_MS } from '../e2e/performanceRunScenario.mjs';
import {
  errorReport,
  loggedErrors,
  PERFORMANCE_TESTIDS,
  viewStillOpening,
} from '../visual/previewServer.mjs';
import { renderThreadParams } from './renderThread.mjs';
import { STEADY_FRAMES } from './steadyWork.mjs';

// Keep the deadline outside the page in case its renderer stops.
export async function profiledViews(page, frames) {
  let timer;
  try {
    const deadline = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('Timed out recording frames')), RECORD_TIMEOUT_MS);
    });
    const result = page.evaluate((count) => globalThis.textscene.profile({ frames: count }), frames);
    return await Promise.race([result, deadline]);
  } finally {
    clearTimeout(timer);
  }
}

export async function recordFrameProfile(
  browser,
  baseUrl,
  { fixture, frames, inGame, playShaders, renderThread }
) {
  const params = renderThreadParams(renderThread);
  const { context, page, diagnostics } = await openTimedFixture(browser, baseUrl, { fixture, params });
  try {
    if (inGame) await page.getByRole('button', { name: IN_GAME_BUTTON }).click();
    if (playShaders) await flipDisplayToggle(page, 'Play shaders');
    await page.getByTestId(PERFORMANCE_TESTIDS.overlay).waitFor();
    const loading = await viewStillOpening(page);
    if (loading) throw new Error(`[${fixture}] ${loading}`);
    await profiledViews(page, STEADY_FRAMES);
    const views = await profiledViews(page, frames);
    if (!views.length || views.some((view) => view.stall || view.frames !== frames))
      throw new Error(`[${fixture}] incomplete frame recording`);
    if (loggedErrors(diagnostics).length) throw new Error(errorReport(diagnostics));
    return {
      fixture,
      browser: browser.version(),
      ...params,
      inGame,
      playShaders: inGame || Boolean(playShaders),
      warmup: STEADY_FRAMES,
      frames,
      views,
    };
  } finally {
    await context.close();
  }
}
