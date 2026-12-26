import { recordFrameProfile } from '../perf/recordFrameProfile.mjs';
import { IN_GAME_FIXTURE } from './inGameScenario.mjs';
import { SMALL_DESKTOP_WINDOW } from './openFixture.mjs';

const FROM = 'unit-sprite2d-magnified.tscn';

/** Exercise the same two recording windows as perf:record --from ... --in-game --draws. */
export function runProfileSceneSwitch(browser, baseUrl) {
  return recordFrameProfile(browser, baseUrl, {
    fixture: IN_GAME_FIXTURE,
    from: FROM,
    frames: 30,
    inGame: true,
    viewport: SMALL_DESKTOP_WINDOW,
    draws: true,
  });
}

function gameDraws(view) {
  return view.timings.steps.find(({ step }) => step === 'SubViewports')?.drawCallsPerFrame ?? 0;
}

export function checkProfileSceneSwitch(gate, { from, fixture, views, drawViews = [] }) {
  gate.check(
    from === FROM && fixture === IN_GAME_FIXTURE,
    `[profile] expected ${FROM} to ${IN_GAME_FIXTURE}, recorded ${from} to ${fixture}`
  );
  gate.check(
    views.length === 1 && drawViews.length === 1,
    `[profile] expected one frame and one draw window, found ${views.length} and ${drawViews.length}`
  );
  if (!views.length || !drawViews.length) return;
  for (const { device } of [...views, ...drawViews]) {
    const opened = new URL(device.url).searchParams.get('fixture');
    gate.check(
      opened === IN_GAME_FIXTURE,
      `[profile] expected ${IN_GAME_FIXTURE}, worker reported ${opened}`
    );
  }
  // The page URL can change before the worker draws the scene. Both windows must see the same game.
  const frames = gameDraws(views[0]);
  const details = gameDraws(drawViews[0]);
  gate.check(
    frames > 0 && frames === details,
    `[profile] expected matching positive game draws per frame, found ${frames} and ${details}`
  );
  // The camera scene draws Square in the game viewport. The opening sprite has no such draw.
  gate.check(
    drawViews[0].draws.some(({ step, object }) => step === 'SubViewports' && object === 'Square'),
    '[profile] the recording missed the game camera’s Square draw'
  );
}
