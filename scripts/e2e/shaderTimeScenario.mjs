import { PNG } from 'pngjs';
import { findCanvas, settledFrame, targetShooter, viewStillOpening } from '../visual/previewServer.mjs';
import { checkDiagnostics } from './diagnostics.mjs';
import { rgbaAt } from '../vscode/pixels.mjs';
import { IN_GAME_BUTTON } from './inGameScenario.mjs';
import { openFixture } from './openFixture.mjs';
import { expandAllTreeRows, selectOutlinerNode } from './outliner.mjs';
import { flipDisplayToggle } from './displayMenu.mjs';

export const SHADER_TIME_FIXTURE = 'in-game/unit-in-game-shader-time.tscn';
/** Its fog fills with `TIME`, so each frame that plays it draws the volumetric fog again. */
const PLAYING_FOG_FIXTURE = 'unit-fog-shader-time-pulse.tscn';
const PLAYER_PATH = 'Main/AnimationPlayer';
const LABEL = `[shader time] ${SHADER_TIME_FIXTURE}`;
const FOG_LABEL = `[shader time] ${PLAYING_FOG_FIXTURE}`;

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
    await settledFrame(page, canvas);
    await playFromAnimationTab(page);
    const animationPlaying = await twoCentres(page);
    await flipDisplayToggle(page, 'Play shaders');
    const shadersPlaying = await twoCentres(page);
    await flipDisplayToggle(page, 'Play shaders');
    const shadersHeld = await twoCentres(page);
    await page.getByRole('button', { name: IN_GAME_BUTTON }).click();
    const reason = await viewStillOpening(page);
    if (reason) throw new Error(`${LABEL}: ${reason}`);
    const game = await twoCentres(page);
    const fog = await playFog(browser, baseUrl);
    return { animationPlaying, shadersPlaying, shadersHeld, game, fog, diagnostics };
  } finally {
    await context.close();
  }
}

/** `stillOpening`: why the view of a fog that never stops changing still counts as opening, or null. */
async function playFog(browser, baseUrl) {
  const { context, page, diagnostics } = await openFixture(browser, baseUrl, {
    fixture: PLAYING_FOG_FIXTURE,
    label: 'shader time',
  });
  try {
    await flipDisplayToggle(page, 'Play shaders');
    const stillOpening = await viewStillOpening(page);
    const [first, later] = await twoShots(page, FOG_LABEL);
    return { stillOpening, isPlaying: !first.equals(later), diagnostics };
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

/** Two shots of the canvas, `SHOT_GAP_MS` apart. */
async function twoShots(page, label) {
  const { canvas, reason } = await findCanvas(page);
  if (reason) throw new Error(`${label}: ${reason}`);
  const shooter = targetShooter(canvas);
  const first = await shooter.shoot();
  await page.waitForTimeout(SHOT_GAP_MS);
  return [first, await shooter.shoot()];
}

const twoCentres = async (page) => (await twoShots(page, LABEL)).map(readCentre);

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
  const { fog } = result;
  gate.check(
    fog.stillOpening === null,
    `${FOG_LABEL} expected a playing fog to leave the canvas idle, got ${fog.stillOpening}`
  );
  gate.check(fog.isPlaying, `${FOG_LABEL} expected Play shaders to run TIME in a fog, got one picture twice`);
  checkDiagnostics(gate, FOG_LABEL, fog.diagnostics);
  checkDiagnostics(gate, '[shader time]', result.diagnostics);
}
