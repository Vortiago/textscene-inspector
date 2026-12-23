import { describe, expect, it } from 'vitest';
import { CLEAN_LOAD, fakeGate } from './gate.testkit.mjs';
import { checkShaderTime, TIME_ZERO_RGB } from './shaderTimeScenario.mjs';

const LATER = [64, 102, 191];
const LATEST = [128, 102, 127];
const HELD = [TIME_ZERO_RGB, TIME_ZERO_RGB];
const RUNNING = [LATER, LATEST];
const PASSING = {
  animationPlaying: HELD,
  shadersPlaying: RUNNING,
  shadersHeld: [LATER, LATER],
  game: RUNNING,
  fog: { stillOpening: null, isPlaying: true, diagnostics: CLEAN_LOAD },
};

function failuresOf(result) {
  const gate = fakeGate();
  checkShaderTime(gate, { ...result, diagnostics: CLEAN_LOAD });
  return gate.failures;
}

describe('checkShaderTime', () => {
  it('passes TIME held by the Animation tab, run by Play shaders, held when it is off, and run In-game', () => {
    expect(failuresOf(PASSING)).toEqual([]);
  });

  it("fails TIME that the Animation tab's play moves", () => {
    expect(failuresOf({ ...PASSING, animationPlaying: RUNNING })).toEqual([
      expect.stringContaining("Animation tab's play to leave TIME at 0"),
    ]);
  });

  it('fails TIME that stands still under Play shaders', () => {
    expect(failuresOf({ ...PASSING, shadersPlaying: HELD })).toEqual([
      expect.stringContaining('Play shaders to run TIME'),
    ]);
  });

  it('fails TIME that runs on after Play shaders is off', () => {
    expect(failuresOf({ ...PASSING, shadersHeld: RUNNING })).toEqual([
      expect.stringContaining('hold once Play shaders is off'),
    ]);
  });

  it('fails a playing fog that keeps the canvas busy for good', () => {
    const stillOpening = 'scene still loading after 180000ms: canvas[aria-busy="true"]';

    expect(failuresOf({ ...PASSING, fog: { ...PASSING.fog, stillOpening } })).toEqual([
      expect.stringContaining('playing fog to leave the canvas idle, got scene still loading'),
    ]);
  });

  it('fails a fog that stands still under Play shaders', () => {
    expect(failuresOf({ ...PASSING, fog: { ...PASSING.fog, isPlaying: false } })).toEqual([
      expect.stringContaining('Play shaders to run TIME in a fog'),
    ]);
  });

  it('fails a page of the fog that logs an error', () => {
    const diagnostics = { ...CLEAN_LOAD, consoleErrors: ['[fog] no program'] };
    expect(failuresOf({ ...PASSING, fog: { ...PASSING.fog, diagnostics } })).toEqual([
      expect.stringContaining('[fog] no program'),
    ]);
  });

  it('fails a game whose TIME stands still', () => {
    expect(failuresOf({ ...PASSING, game: HELD })).toEqual([
      expect.stringContaining('TIME to run in the In-game view'),
    ]);
  });
});
