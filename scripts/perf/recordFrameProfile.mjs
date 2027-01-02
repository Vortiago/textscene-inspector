import { isDeepStrictEqual } from 'node:util';
import { flipDisplayToggle } from '../e2e/displayMenu.mjs';
import { IN_GAME_BUTTON } from '../e2e/inGameScenario.mjs';
import { switchFixture } from '../e2e/openFixture.mjs';
import { openTimedFixture, RECORD_TIMEOUT_MS, recordWaitMs } from '../e2e/performanceRunScenario.mjs';
import {
  clearDiagnostics,
  errorReport,
  loggedErrors,
  PERFORMANCE_TESTIDS,
  viewStillOpening,
} from '../visual/previewServer.mjs';
import { recordCameraGesture } from './cameraGestures.mjs';
import { checkedCpuFrames, profileFrameCpu } from './frameCpu.mjs';
import { hostActivity, hostCounters } from './hostActivity.mjs';
import { renderThreadParams } from './renderThread.mjs';
import { STEADY_FRAMES } from './steadyWork.mjs';

// Keep the deadline outside the page in case its renderer stops.
export async function profiledViews(page, frames, { frameMs, ...options } = {}) {
  const waitMs = recordWaitMs(frames, frameMs, options);
  let timer;
  try {
    const deadline = new Promise((_, reject) => {
      timer = setTimeout(
        () => reject(new Error(`Timed out recording ${frames} frames in ${waitMs} ms`)),
        waitMs
      );
    });
    const result = page.evaluate((request) => globalThis.textscene.profile(request), { frames, ...options });
    return await Promise.race([result, deadline]);
  } finally {
    clearTimeout(timer);
  }
}

// The page returns all views together. The last one to finish sets the pace.
function slowestMs(intervals) {
  return Math.max(0, ...intervals.filter(Number.isFinite));
}

/** Each panel shows Measuring until its first window arrives. Wait for the slow views too. */
export async function slowestPanelMs(page) {
  const panels = await page.getByTestId(PERFORMANCE_TESTIDS.overlay).all();
  const intervals = await Promise.all(
    panels.map((panel) =>
      panel.getByTestId(PERFORMANCE_TESTIDS.frameMs).textContent({ timeout: RECORD_TIMEOUT_MS })
    )
  );
  return slowestMs(intervals.map(Number.parseFloat));
}

async function waitForProfileScene(page, diagnostics, fixture, game) {
  await page.getByTestId(PERFORMANCE_TESTIDS.overlay).first().waitFor({ timeout: RECORD_TIMEOUT_MS });
  const loading = await viewStillOpening(page);
  if (loading) throw new Error(`[${fixture}] ${loading}`);
  if (loggedErrors(diagnostics).length) throw new Error(`[${fixture}] ${errorReport(diagnostics)}`);
  if (game && (await game.getAttribute('aria-pressed')) !== 'true')
    throw new Error(`[${fixture}] expected the In-game view to be active`);
}

export async function recordFrameProfile(
  browser,
  baseUrl,
  {
    fixture,
    frames,
    inGame,
    playShaders,
    renderThread,
    viewport,
    deviceScaleFactor,
    draws,
    cpuFrames,
    cpu,
    from,
    gesture,
  }
) {
  const params = renderThreadParams(cpu ? 'page' : renderThread);
  const { context, page, diagnostics } = await openTimedFixture(browser, baseUrl, {
    fixture: from ?? fixture,
    params,
    viewport,
    deviceScaleFactor,
  });
  try {
    // Changing mode replaces the canvas. Enter the requested mode before the first scene settles.
    const game = inGame && page.getByRole('button', { name: IN_GAME_BUTTON });
    if (game) await game.click();
    if (playShaders) await flipDisplayToggle(page, 'Play shaders');
    if (from) {
      await waitForProfileScene(page, diagnostics, from, game);
      clearDiagnostics(diagnostics);
      await switchFixture(page, fixture);
    }
    await waitForProfileScene(page, diagnostics, fixture, game);
    const frameMs = await slowestPanelMs(page);
    const motion = await recordCameraGesture(page, gesture);
    const warmup = await profiledViews(page, STEADY_FRAMES, { frameMs });
    const before = hostCounters();
    const record = () =>
      profiledViews(page, frames, {
        frameMs: slowestMs(warmup.map((view) => view.frameMs)),
        waitForGpu: true,
        ...((cpu || cpuFrames) && { cpuFrames: true }),
      });
    const views = cpu
      ? [
          await profileFrameCpu(
            page,
            async () => {
              const recorded = await record();
              if (recorded.length !== 1) throw new Error('--cpu needs one active view');
              return recorded[0];
            },
            cpuFrames
          ),
        ]
      : await record();
    const host = hostActivity(before, hostCounters());
    if (!views.length || views.some((view) => view.stall || view.frames !== frames))
      throw new Error(`[${fixture}] incomplete frame recording`);
    if (cpuFrames) views.forEach(checkedCpuFrames);
    // Keep the extra queries out of the frame sample. The second window can skip the gaps between draws.
    const drawViews =
      draws &&
      (await profiledViews(page, frames, {
        frameMs: slowestMs(views.map((view) => view.frameMs)),
        draws: 'only',
        waitForGpu: true,
      }));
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
      ...motion,
      browser: browser.version(),
      ...params,
      inGame,
      playShaders: inGame || Boolean(playShaders),
      warmup: STEADY_FRAMES,
      frames,
      views,
      ...(host && { host }),
      ...(drawViews && { drawViews }),
    };
  } finally {
    await context.close();
  }
}
