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

export function profileSceneSwitchProblem({ from, fixture, inGame, views, drawViews = [] }) {
  if (!inGame) return 'expected an In-game recording';
  if (from !== FROM || fixture !== IN_GAME_FIXTURE)
    return `expected ${FROM} to ${IN_GAME_FIXTURE}, recorded ${from} to ${fixture}`;
  if (views.length !== 1 || drawViews.length !== 1)
    return `expected one frame and one draw window, found ${views.length} and ${drawViews.length}`;
  for (const { device } of [...views, ...drawViews]) {
    const opened = new URL(device.url).searchParams.get('fixture');
    if (opened !== IN_GAME_FIXTURE) return `expected ${IN_GAME_FIXTURE}, worker reported ${opened}`;
  }
  // The page URL can change before the worker draws the scene. Both windows must see the same game.
  const frames = gameDraws(views[0]);
  const details = gameDraws(drawViews[0]);
  if (!(frames > 0 && frames === details))
    return `expected matching positive game draws per frame, found ${frames} and ${details}`;
  // The camera scene draws Square in the game viewport. The opening sprite has no such draw.
  if (!drawViews[0].draws.some(({ step, object }) => step === 'SubViewports' && object === 'Square'))
    return 'the recording missed the game camera’s Square draw';
  return null;
}

export function checkProfileSceneSwitch(gate, result) {
  const problem = profileSceneSwitchProblem(result);
  gate.check(!problem, `[profile] ${problem}`);
}
