import { describe, expect, it } from 'vitest';
import { PNG } from 'pngjs';
import { CLEAN_LOAD, fakeGate } from './gate.testkit.mjs';
import { checkParticlesPlay, movedPixelsByHalf } from './particlesPlayScenario.mjs';

const STILL = { cpu: 0, gpu: 0 };
const MOVING = { cpu: 120, gpu: 80 };
const CAPTURE = { gameRepeats: true, openingMatches: true, playing: true, steps: 1 };
const PASSING = { held: STILL, playing: MOVING, game: MOVING, capture: CAPTURE };

function failuresOf(result) {
  const gate = fakeGate();
  checkParticlesPlay(gate, { ...result, diagnostics: CLEAN_LOAD });
  return gate.failures;
}

/** A 4×1 black PNG with the pixel at `x` set to `value` on every channel. */
function pngWith(x, value) {
  const png = new PNG({ width: 4, height: 1 });
  png.data.fill(0);
  for (let channel = 0; channel < 3; channel++) png.data[x * 4 + channel] = value;
  for (let pixel = 0; pixel < 4; pixel++) png.data[pixel * 4 + 3] = 255;
  return PNG.sync.write(png);
}

describe('checkParticlesPlay', () => {
  it.each([
    [{ gameRepeats: false }, 'In-game particle poses changed'],
    [{ openingMatches: false }, 'did not start at the held editor pose'],
    [{ steps: 0 }, 'did not step particles'],
    [{ playing: false }, 'did not step particles'],
  ])('fails mismatched capture playback %j', (changed, message) => {
    expect(failuresOf({ ...PASSING, capture: { ...CAPTURE, ...changed } })).toEqual([
      expect.stringContaining(message),
    ]);
  });

  it('passes emitters held with Play shaders off, stepped with it on, and stepped In-game', () => {
    expect(failuresOf(PASSING)).toEqual([]);
  });

  it('fails an emitter that moves with Play shaders off', () => {
    expect(failuresOf({ ...PASSING, held: { cpu: 0, gpu: 5 } })).toEqual([
      expect.stringContaining('gpu emitter to hold with Play shaders off'),
    ]);
  });

  it('fails an emitter that Play shaders does not step', () => {
    expect(failuresOf({ ...PASSING, playing: { cpu: 0, gpu: 80 } })).toEqual([
      expect.stringContaining('Play shaders to step the cpu emitter'),
    ]);
  });

  it('fails an emitter that the In-game view does not step', () => {
    expect(failuresOf({ ...PASSING, game: STILL })).toEqual([
      expect.stringContaining('In-game view to step the cpu emitter'),
      expect.stringContaining('In-game view to step the gpu emitter'),
    ]);
  });
});

describe('movedPixelsByHalf', () => {
  it('counts a moved pixel in the half it sits in', () => {
    expect(movedPixelsByHalf(pngWith(3, 0), pngWith(3, 200))).toEqual({ cpu: 0, gpu: 1 });
  });

  it('counts no pixel for two equal shots', () => {
    expect(movedPixelsByHalf(pngWith(0, 90), pngWith(0, 90))).toEqual({ cpu: 0, gpu: 0 });
  });

  it('counts no pixel for a change within the noise of the rasteriser (edge case)', () => {
    expect(movedPixelsByHalf(pngWith(1, 100), pngWith(1, 106))).toEqual({ cpu: 0, gpu: 0 });
  });
});
