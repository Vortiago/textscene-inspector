import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { captureOursIn, timedCapture, timedReportIn } from '../godot-ref/capture-ours.mjs';
import { compareImageData } from '../visual/imageDelta.mjs';
import { settledFrame, viewStillOpening } from '../visual/previewServer.mjs';
import { checkDiagnostics } from './diagnostics.mjs';
import { IN_GAME_BUTTON } from './inGameScenario.mjs';
import { openFixture, playbackShots } from './openFixture.mjs';
import { flipDisplayToggle } from './displayMenu.mjs';

export const PARTICLES_PLAY_FIXTURE = 'in-game/unit-in-game-particles-play.tscn';
const LABEL = `[particles play] ${PARTICLES_PLAY_FIXTURE}`;

// A rising spark crosses its own size in well under this gap.
const SHOT_GAP_MS = 700;
/** SwiftShader links the GPU emitter's process program for seconds before its first step. */
const MAX_SHOT_PAIRS = 8;
/** A channel moves more than this only where a particle moved, not where the rasteriser dithers. */
const CHANNEL_NOISE = 8;
/** SwiftShader lacks the extension, so three polls the GPU emitter's `compileAsync` on a timer. */
const NO_PARALLEL_COMPILE = /^THREE\.WebGLRenderer: KHR_parallel_shader_compile extension not supported\./;
/** The fixture's CPU emitter draws in the left half of the view, its GPU emitter in the right. */
const HALVES = ['cpu', 'gpu'];

/** Pixels whose colour moved between `a` and `b`, in the left and the right half of the canvas. */
export function movedPixelsByHalf(a, b) {
  const first = PNG.sync.read(a);
  const second = PNG.sync.read(b);
  const movedIn = (left, width) =>
    compareImageData(halfOf(first, left, width), halfOf(second, left, width), { overDelta: CHANNEL_NOISE })
      .over.pixels;
  const half = Math.floor(first.width / 2);
  return { cpu: movedIn(0, half), gpu: movedIn(half, first.width - half) };
}

/** The columns from `left`, `width` wide, of a decoded `png`. */
function halfOf(png, left, width) {
  const data = new Uint8Array(width * png.height * 4);
  for (let y = 0; y < png.height; y++) {
    const row = (y * png.width + left) * 4;
    data.set(png.data.subarray(row, row + width * 4), y * width * 4);
  }
  return { width, height: png.height, data };
}

/** The pixels each emitter moved in each step: Play shaders off, then on, then In-game. */
export async function runParticlesPlayScenario(browser, baseUrl) {
  const capture = await particleCaptures(browser, baseUrl);
  const { context, page, canvas, diagnostics } = await openFixture(browser, baseUrl, {
    fixture: PARTICLES_PLAY_FIXTURE,
    label: 'particles play',
  });
  try {
    await settledFrame(page, canvas);
    const held = await movedBetweenShots(page);
    await flipDisplayToggle(page, 'Play shaders');
    const playing = await movedInBothHalves(page);
    await flipDisplayToggle(page, 'Play shaders');
    await page.getByRole('button', { name: IN_GAME_BUTTON }).click();
    const reason = await viewStillOpening(page);
    if (reason) throw new Error(`${LABEL}: ${reason}`);
    const game = await movedInBothHalves(page);
    return { held, playing, game, capture, diagnostics };
  } finally {
    await context.close();
  }
}

async function particleCaptures(browser, baseUrl) {
  const fixture = PARTICLES_PLAY_FIXTURE;
  const game = { fixture, inGameFrame: { width: 320, height: 180 } };
  const first = await captureOursIn(browser, baseUrl, game);
  const settled = await captureOursIn(browser, baseUrl, { ...game, hostCalls: [{ settle: true }] });
  const editor = { fixture, sceneCamera: true, canvas: { width: 480, height: 270 } };
  const opening = await captureOursIn(browser, baseUrl, timedCapture(editor));
  const directory = await mkdtemp(join(tmpdir(), 'particles-play-'));
  try {
    const file = join(directory, 'timing', 'opening.png');
    const { recording, capture } = await timedReportIn(browser, baseUrl, {
      ...editor,
      gpuTimeFrames: 24,
      opening: file,
    });
    const saved = await readFile(file);
    if ('opening' in capture) throw new Error('The opening path changed the recorded view');
    if (recording.openingSha256 !== createHash('sha256').update(saved).digest('hex'))
      throw new Error('The opening PNG differs from the timed recording');
    return {
      gameRepeats: first.equals(settled),
      openingMatches: saved.equals(opening),
      steps: recording.timings.particleStepsPerFrame,
    };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

/** The first shot pair where both emitters moved, or the last pair taken. */
async function movedInBothHalves(page) {
  let moved = await movedBetweenShots(page);
  for (let pair = 1; pair < MAX_SHOT_PAIRS && HALVES.some((half) => moved[half] === 0); pair++) {
    moved = await movedBetweenShots(page);
  }
  return moved;
}

async function movedBetweenShots(page) {
  const [first, later] = await playbackShots(page, LABEL, SHOT_GAP_MS);
  return movedPixelsByHalf(first, later);
}

/** Records the scenario's claims on `gate`. */
export function checkParticlesPlay(gate, result) {
  const { capture } = result;
  gate.check(capture.gameRepeats, `${LABEL} In-game particle poses changed across reference captures`);
  gate.check(capture.openingMatches, `${LABEL} GPU recording did not start at the held editor pose`);
  gate.check(capture.steps > 0, `${LABEL} GPU recording did not step particles`);
  for (const half of HALVES) {
    gate.check(
      result.held[half] === 0,
      `${LABEL} expected the ${half} emitter to hold with Play shaders off, got ${result.held[half]} px moved`
    );
    gate.check(
      result.playing[half] > 0,
      `${LABEL} expected Play shaders to step the ${half} emitter in the 3D editor, got no pixel moved`
    );
    gate.check(
      result.game[half] > 0,
      `${LABEL} expected the In-game view to step the ${half} emitter with Play shaders off, got no pixel moved`
    );
  }
  checkDiagnostics(gate, '[particles play]', result.diagnostics, { expectedWarnings: [NO_PARALLEL_COMPILE] });
}
