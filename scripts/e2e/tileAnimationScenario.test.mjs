import { PNG } from 'pngjs';
import { describe, expect, it, vi } from 'vitest';
import * as capture from '../visual/preview/capture.mjs';
import * as fixture from './openFixture.mjs';
import { CLEAN_LOAD, fakeGate } from './gate.testkit.mjs';
import { checkTileAnimation, runTileAnimationScenario } from './tileAnimationScenario.mjs';

const RED = ['red', 'red'];
const GREEN = ['green', 'green'];
const BLUE = ['blue', 'blue'];
const PASSING = {
  initial: RED,
  playing: [RED, RED, GREEN],
  held: [GREEN, GREEN],
  game: [BLUE, RED],
  diagnostics: CLEAN_LOAD,
};

function failures(overrides = {}) {
  const gate = fakeGate();
  checkTileAnimation(gate, { ...PASSING, ...overrides });
  return gate.failures;
}

describe('runTileAnimationScenario', () => {
  function solid(red, green, blue) {
    const png = new PNG({ width: 1, height: 1 });
    png.data.set([red, green, blue, 255]);
    return PNG.sync.write(png);
  }

  const red = solid(204, 51, 51);
  const green = solid(51, 178, 76);
  const blue = solid(51, 102, 204);

  function stubPlayback(onTestFinished) {
    const button = () => ({ click: vi.fn() });
    const page = { getByTestId: button, getByRole: button };
    onTestFinished(() => vi.restoreAllMocks());
    vi.spyOn(fixture, 'openFixture').mockResolvedValue({
      page,
      context: { close: vi.fn() },
      diagnostics: CLEAN_LOAD,
    });
    vi.spyOn(capture, 'settledFrame').mockResolvedValue(red);
    vi.spyOn(capture, 'viewStillOpening').mockResolvedValue(null);
    return vi.spyOn(fixture, 'playbackShots');
  }

  it('fails a pause that keeps moving without a second play', async ({ onTestFinished }) => {
    const shots = stubPlayback(onTestFinished);
    for (const pair of [
      [red, green],
      [green, blue],
      [blue, blue],
      [green, red],
    ])
      shots.mockResolvedValueOnce(pair);
    const result = await runTileAnimationScenario(null, '');
    expect(shots).toHaveBeenCalledTimes(4);
    expect(failures(result)).toEqual([expect.stringContaining('hold a later frame')]);
  });

  it.for(['green', 'red'])(
    'retries a red pause once and checks the second pause on %s',
    async (colour, { onTestFinished }) => {
      const paused = colour === 'red' ? red : green;
      const shots = stubPlayback(onTestFinished);
      for (const held of [red, paused]) {
        shots.mockResolvedValueOnce([red, green]);
        shots.mockResolvedValueOnce([held, held]).mockResolvedValueOnce([held, held]);
      }
      shots.mockResolvedValueOnce([green, red]);
      const result = await runTileAnimationScenario(null, '');
      expect(shots).toHaveBeenCalledTimes(7);
      expect(result.held).toEqual(Array(4).fill([colour, colour]));
      expect(failures(result)).toHaveLength(colour === 'red' ? 1 : 0);
    }
  );
});

describe('checkTileAnimation', () => {
  it('accepts tiles that advance together and hold after disabling Play shaders', () => {
    expect(failures()).toEqual([]);
  });

  it('accepts a pause that lands on blue after the last green screenshot', () => {
    expect(failures({ held: [BLUE, BLUE, BLUE, BLUE] })).toEqual([]);
  });

  it('fails if the paused tiles change between non-opening frames', () => {
    expect(failures({ held: [GREEN, BLUE] })).toContainEqual(expect.stringContaining('hold'));
  });

  it('fails if the editor opens on a later frame', () => {
    expect(failures({ initial: GREEN })).toContainEqual(expect.stringContaining('open'));
  });

  it.each(['playing', 'game'])('fails a static %s view', (stage) => {
    const result = failures({ [stage]: PASSING.held });
    expect(result).toContainEqual(expect.stringContaining('advance'));
  });

  it('fails a SubViewport that lags the main canvas', () => {
    const result = failures({ playing: [RED, ['green', 'red']] });
    expect(result).toContainEqual(expect.stringContaining('SubViewport'));
  });

  it.each([
    [null, 'red'],
    ['red', null],
    [null, null],
  ])('fails when a square disappears: %s and %s', (main, view) => {
    expect(failures({ game: [GREEN, [main, view]] })).toContainEqual(expect.stringContaining('visible'));
  });

  it('fails if the tiles keep moving after disabling Play shaders', () => {
    expect(failures({ held: [GREEN, GREEN, GREEN, RED] })).toContainEqual(expect.stringContaining('hold'));
  });

  it('fails if disabling Play shaders resets the tiles to their opening frame', () => {
    expect(failures({ held: [RED, RED] })).toContainEqual(expect.stringContaining('hold'));
  });

  it('fails if the browser logs an error', () => {
    const diagnostics = { ...CLEAN_LOAD, consoleErrors: ['tile upload failed'] };
    expect(failures({ diagnostics })).toContainEqual(expect.stringContaining('tile upload failed'));
  });
});
