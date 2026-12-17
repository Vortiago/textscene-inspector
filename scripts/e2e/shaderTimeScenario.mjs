import { PNG } from 'pngjs';
import { findCanvas, settleCanvas, targetShooter, viewStillOpening } from '../visual/previewServer.mjs';
import { checkDiagnostics } from './diagnostics.mjs';
import { rgbaAt } from '../vscode/pixels.mjs';
import { IN_GAME_BUTTON } from './inGameScenario.mjs';
import { openFixture } from './openFixture.mjs';
import { expandAllTreeRows, selectOutlinerNode } from './outliner.mjs';

export const SHADER_TIME_FIXTURE = 'in-game/unit-in-game-shader-time.tscn';
const PLAYER_PATH = 'Main/AnimationPlayer';
const LABEL = `[shader time] ${SHADER_TIME_FIXTURE}`;

/** The fixture's colour at `TIME` 0: `vec4(0, 0.4, 1, 1)`. */
export const TIME_ZERO_RGB = [0, 102, 255];

// Half a second moves the pulse's red by a quarter of its range.
const SHOT_GAP_MS = 500;

/** The RGB at the canvas's centre, which the shaded polygon covers in both views. */
function readCentre(buffer) {
  const png = PNG.sync.read(buffer);
  return rgbaAt(png, { x: Math.floor(png.width / 2), y: Math.floor(png.height / 2) }).slice(0, 3);
}

/** Two centres in each step: the Animation tab plays, Play shaders on, Play shaders off, then In-game. */
export async function runShaderTimeScenario(browser, baseUrl) {
  const { context, page, canvas, diagnostics } = await openFixture(browser, baseUrl, {
    fixture: SHADER_TIME_FIXTURE,
    label: 'shader time',
  });
  try {
    await settleCanvas(page, canvas);
    await playFromAnimationTab(page);
    const animationPlaying = await twoCentres(page);
    await flipPlayShaders(page);
    const shadersPlaying = await twoCentres(page);
    await flipPlayShaders(page);
    const shadersHeld = await twoCentres(page);
    await page.getByRole('button', { name: IN_GAME_BUTTON }).click();
    const reason = await viewStillOpening(page);
    if (reason) throw new Error(`${LABEL}: ${reason}`);
    const game = await twoCentres(page);
    return { animationPlaying, shadersPlaying, shadersHeld, game, diagnostics };
  } finally {
    await context.close();
  }
}

async function playFromAnimationTab(page) {
  await expandAllTreeRows(page);
  await selectOutlinerNode(page, PLAYER_PATH);
  await page.getByRole('tab', { name: 'Animation', exact: true }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
}

async function flipPlayShaders(page) {
  await page.getByTestId('display-menu-button').click();
  await page.getByTestId('display-toggle-Play shaders').click();
  await page.getByTestId('display-menu-button').click();
}

/** The centre of two shots `SHOT_GAP_MS` apart. */
async function twoCentres(page) {
  const { canvas, reason } = await findCanvas(page);
  if (reason) throw new Error(`${LABEL}: ${reason}`);
  const shooter = targetShooter(canvas);
  const first = readCentre(await shooter.shoot());
  await page.waitForTimeout(SHOT_GAP_MS);
  return [first, readCentre(await shooter.shoot())];
}

const isSame = (a, b) => a.every((channel, index) => channel === b[index]);

/** Records the scenario's claims on `gate`. */
export function checkShaderTime(gate, result) {
  const [animationFirst, animationLater] = result.animationPlaying;
  gate.check(
    isSame(animationFirst, TIME_ZERO_RGB) && isSame(animationLater, TIME_ZERO_RGB),
    `${LABEL} expected the Animation tab's play to leave TIME at 0 (${TIME_ZERO_RGB}), got ${animationFirst} then ${animationLater}`
  );
  const [playingFirst, playingLater] = result.shadersPlaying;
  gate.check(
    !isSame(playingFirst, playingLater),
    `${LABEL} expected Play shaders to run TIME in the 2D editor, got ${playingFirst} twice`
  );
  const [heldFirst, heldLater] = result.shadersHeld;
  gate.check(
    isSame(heldFirst, heldLater),
    `${LABEL} expected TIME to hold once Play shaders is off, got ${heldFirst} then ${heldLater}`
  );
  const [gameFirst, gameLater] = result.game;
  gate.check(
    !isSame(gameFirst, gameLater),
    `${LABEL} expected TIME to run in the In-game view with Play shaders off, got ${gameFirst} twice`
  );
  checkDiagnostics(gate, '[shader time]', result.diagnostics);
}
