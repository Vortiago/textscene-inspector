import { PNG } from 'pngjs';
import { findCanvas, sceneStillLoading, settleCanvas, targetShooter } from '../visual/previewServer.mjs';
import { checkDiagnostics } from './diagnostics.mjs';
import { IN_GAME_BUTTON } from './inGameScenario.mjs';
import { openFixture } from './openFixture.mjs';
import { expandAllTreeRows, selectOutlinerNode } from './outliner.mjs';

export const SHADER_TIME_FIXTURE = 'in-game/unit-in-game-shader-time.tscn';
const PLAYER_PATH = 'Main/AnimationPlayer';

/** The fixture's colour at `TIME` 0: `vec4(0, 0.4, 1, 1)`. */
export const TIME_ZERO_RGB = [0, 102, 255];

// Half a second moves the pulse's red by a quarter of its range.
const SHOT_GAP_MS = 500;

/** The RGB at the canvas's centre, which the shaded polygon covers in both views. */
export function readCentre(buffer) {
  const png = PNG.sync.read(buffer);
  const i = (Math.floor(png.height / 2) * png.width + Math.floor(png.width / 2)) * 4;
  return [png.data[i], png.data[i + 1], png.data[i + 2]];
}

export async function runInGameShaderTimeScenario(browser, baseUrl) {
  const { context, page, canvas, diagnostics } = await openFixture(browser, baseUrl, {
    fixture: SHADER_TIME_FIXTURE,
    label: 'in-game shader time',
  });
  try {
    await settleCanvas(page, canvas);
    await expandAllTreeRows(page);
    await selectOutlinerNode(page, PLAYER_PATH);
    const editor = await twoCentres(page);
    await page.getByRole('button', { name: IN_GAME_BUTTON }).click();
    const reason = await sceneStillLoading(page);
    if (reason) throw new Error(`[in-game shader time] ${SHADER_TIME_FIXTURE}: ${reason}`);
    const game = await twoCentres(page);
    return { editor, game, diagnostics };
  } finally {
    await context.close();
  }
}

/** The centre of two shots `SHOT_GAP_MS` apart. */
async function twoCentres(page) {
  const { canvas, reason } = await findCanvas(page);
  if (reason) throw new Error(`[in-game shader time] ${SHADER_TIME_FIXTURE}: ${reason}`);
  const shooter = targetShooter(canvas);
  const first = readCentre(await shooter.shoot());
  await page.waitForTimeout(SHOT_GAP_MS);
  return [first, readCentre(await shooter.shoot())];
}

const isSame = (a, b) => a.every((channel, index) => channel === b[index]);

/** Records the scenario's claims on `gate`. */
export function checkInGameShaderTime(gate, result) {
  const label = `[in-game shader time] ${SHADER_TIME_FIXTURE}`;
  const [editorFirst, editorLater] = result.editor;
  gate.check(
    isSame(editorFirst, TIME_ZERO_RGB) && isSame(editorLater, TIME_ZERO_RGB),
    `${label} expected the 2D editor to hold TIME at 0 (${TIME_ZERO_RGB}), got ${editorFirst} then ${editorLater}`
  );
  const [gameFirst, gameLater] = result.game;
  gate.check(
    !isSame(gameFirst, gameLater),
    `${label} expected TIME to run in the In-game view with the player selected, got ${gameFirst} twice`
  );
  checkDiagnostics(gate, '[in-game shader time]', result.diagnostics);
}
