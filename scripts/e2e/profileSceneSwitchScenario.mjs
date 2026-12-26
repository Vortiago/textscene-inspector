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

export function checkProfileSceneSwitch(gate, { from, fixture, views, drawViews = [] }) {
  gate.check(from === FROM && fixture === IN_GAME_FIXTURE, `[profile] recorded ${from} to ${fixture}`);
  gate.check(views.length > 0 && drawViews.length === views.length, '[profile] missing frame or draw window');
  for (const { device } of [...views, ...drawViews]) {
    const opened = new URL(device.url).searchParams.get('fixture');
    gate.check(opened === IN_GAME_FIXTURE, `[profile] worker reported ${opened} after the switch`);
  }
  // The camera scene draws Square in the game viewport. The opening sprite has no such draw.
  gate.check(
    drawViews.some(({ draws }) =>
      draws.some(({ step, object }) => step === 'SubViewports' && object === 'Square')
    ),
    '[profile] the recording missed the game camera’s Square draw'
  );
}
