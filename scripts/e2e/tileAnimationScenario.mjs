import { PNG } from 'pngjs';
import { CANVAS_2D_CAPTURE, settledFrame, viewStillOpening } from '../visual/previewServer.mjs';
import { rgbaAt } from '../vscode/pixels.mjs';
import { checkDiagnostics } from './diagnostics.mjs';
import { flipDisplayToggle } from './displayMenu.mjs';
import { IN_GAME_BUTTON } from './inGameScenario.mjs';
import { openFixture, playbackShots, SMALL_DESKTOP_WINDOW } from './openFixture.mjs';

export const TILE_ANIMATION_FIXTURE = 'unit-tile-map-layer-animation.tscn';
const LABEL = `[tile animation] ${TILE_ANIMATION_FIXTURE}`;
const COLOURS = new Map([
  ['204,51,51', 'red'],
  ['51,178,76', 'green'],
  ['51,102,204', 'blue'],
]);
// Two gaps exceed the longest frame, two seconds of green.
const SHOT_GAP_MS = 1050;
const HOLD_PAIRS = 2;
const MAX_PLAY_PAIRS = 8;

function readTiles(buffer) {
  const png = PNG.sync.read(buffer);
  const y = Math.floor(png.height / 2);
  return [480, 672].map((centre) => {
    const x = Math.floor((centre * png.width) / CANVAS_2D_CAPTURE.width);
    const rgb = rgbaAt(png, { x, y }).slice(0, 3);
    return COLOURS.get(rgb.join(',')) ?? null;
  });
}

const advanced = (shots) => shots.some(([main]) => main !== shots[0][0]);

async function sampleTiles(page, pairs, done) {
  const shots = [];
  for (let pair = 0; pair < pairs; pair++) {
    shots.push(...(await playbackShots(page, LABEL, SHOT_GAP_MS)).map(readTiles));
    if (done?.(shots)) break;
  }
  return shots;
}

async function playToPause(page, playing) {
  await flipDisplayToggle(page, 'Play shaders');
  const shots = await sampleTiles(
    page,
    MAX_PLAY_PAIRS,
    (samples) => advanced(samples) && samples.at(-1)[0] === 'green'
  );
  playing.push(...shots);
  await flipDisplayToggle(page, 'Play shaders');
  return sampleTiles(page, HOLD_PAIRS);
}

export async function runTileAnimationScenario(browser, baseUrl) {
  const { context, page, canvas, diagnostics } = await openFixture(browser, baseUrl, {
    fixture: TILE_ANIMATION_FIXTURE,
    label: 'tile animation',
    viewport: SMALL_DESKTOP_WINDOW,
  });
  try {
    const initial = readTiles(await settledFrame(page, canvas));
    const playing = [];
    let held = await playToPause(page, playing);
    // A slow menu click can miss green and blue. A reset to red on every pause must still fail.
    if (advanced(playing) && held.every(([main, view]) => main === 'red' && view === 'red'))
      held = await playToPause(page, playing);
    await page.getByRole('button', { name: IN_GAME_BUTTON }).click();
    const reason = await viewStillOpening(page);
    if (reason) throw new Error(`${LABEL}: ${reason}`);
    const game = await sampleTiles(page, MAX_PLAY_PAIRS, advanced);
    return { initial, playing, held, game, diagnostics };
  } finally {
    await context.close();
  }
}

export function checkTileAnimation(gate, { initial, playing, held, game, diagnostics }) {
  const shots = [initial, ...playing, ...held, ...game];
  gate.check(initial[0] === 'red', `${LABEL} expected the editor to open on red, got ${initial}`);
  gate.check(
    shots.every(([main, view]) => main && view),
    `${LABEL} expected both tiles to stay visible`
  );
  gate.check(
    shots.every(([main, view]) => main === view),
    `${LABEL} the SubViewport differs from the main canvas`
  );
  gate.check(advanced(playing), `${LABEL} expected Play shaders to advance the tiles in the editor`);
  const paused = held[0][0];
  gate.check(
    (paused === 'green' || paused === 'blue') && held.every(([main]) => main === paused),
    `${LABEL} expected the editor to hold a later frame with Play shaders off, got ${held}`
  );
  gate.check(advanced(game), `${LABEL} expected In-game to advance the tiles with Play shaders off`);
  checkDiagnostics(gate, LABEL, diagnostics);
}
