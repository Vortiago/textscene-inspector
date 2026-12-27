import { isDeepStrictEqual } from 'node:util';
import { flipDisplayToggle } from '../e2e/displayMenu.mjs';
import { IN_GAME_BUTTON } from '../e2e/inGameScenario.mjs';
import { switchFixture } from '../e2e/openFixture.mjs';
import { openTimedFixture, RECORD_TIMEOUT_MS } from '../e2e/performanceRunScenario.mjs';
import {
  clearDiagnostics,
  errorReport,
  loggedErrors,
  PERFORMANCE_TESTIDS,
  viewStillOpening,
} from '../visual/previewServer.mjs';
import { renderThreadParams } from './renderThread.mjs';
import { STEADY_FRAMES } from './steadyWork.mjs';

// Keep the deadline outside the page in case its renderer stops.
export async function profiledViews(page, frames, options) {
  let timer;
  try {
    const deadline = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('Timed out recording frames')), RECORD_TIMEOUT_MS);
    });
    const result = page.evaluate((request) => globalThis.textscene.profile(request), { frames, ...options });
    return await Promise.race([result, deadline]);
  } finally {
    clearTimeout(timer);
  }
}

async function waitForProfileScene(page, diagnostics, fixture) {
  await page.getByTestId(PERFORMANCE_TESTIDS.overlay).waitFor();
  const loading = await viewStillOpening(page);
  if (loading) throw new Error(`[${fixture}] ${loading}`);
  if (loggedErrors(diagnostics).length) throw new Error(`[${fixture}] ${errorReport(diagnostics)}`);
}

export async function recordFrameProfile(
  browser,
  baseUrl,
  { fixture, frames, inGame, playShaders, renderThread, viewport, deviceScaleFactor, draws, from }
) {
  const params = renderThreadParams(renderThread);
  const { context, page, diagnostics } = await openTimedFixture(browser, baseUrl, {
    fixture: from ?? fixture,
    params,
    viewport,
    deviceScaleFactor,
  });
  try {
    // Changing mode replaces the canvas. Enter the requested mode before the first scene settles.
    if (inGame) await page.getByRole('button', { name: IN_GAME_BUTTON }).click();
    if (playShaders) await flipDisplayToggle(page, 'Play shaders');
    if (from) {
      await waitForProfileScene(page, diagnostics, from);
      clearDiagnostics(diagnostics);
      await switchFixture(page, fixture);
    }
    await waitForProfileScene(page, diagnostics, fixture);
    if (from && inGame) {
      const game = page.getByRole('button', { name: IN_GAME_BUTTON });
      if ((await game.getAttribute('aria-pressed')) !== 'true')
        throw new Error(`[${fixture}] left In-game when switching from ${from}`);
    }
    await profiledViews(page, STEADY_FRAMES);
    const views = await profiledViews(page, frames, { waitForGpu: true });
    if (!views.length || views.some((view) => view.stall || view.frames !== frames))
      throw new Error(`[${fixture}] incomplete frame recording`);
    // Timing each draw adds a query to it. Keep that work out of the frame sample.
    const drawViews = draws && (await profiledViews(page, frames, { draws: true, waitForGpu: true }));
    if (
      drawViews &&
      (drawViews.length !== views.length ||
        drawViews.some((view) => view.stall || view.frames !== frames || !Array.isArray(view.draws)))
    )
      throw new Error(`[${fixture}] incomplete draw recording`);
    if (drawViews && drawViews.some(({ device }, index) => !isDeepStrictEqual(views[index].device, device)))
      throw new Error(`[${fixture}] view changed between the frame and draw recordings`);
    if (loggedErrors(diagnostics).length) throw new Error(`[${fixture}] ${errorReport(diagnostics)}`);
    return {
      fixture,
      ...(from && { from }),
      browser: browser.version(),
      ...params,
      inGame,
      playShaders: inGame || Boolean(playShaders),
      warmup: STEADY_FRAMES,
      frames,
      views,
      ...(drawViews && { drawViews }),
    };
  } finally {
    await context.close();
  }
}
