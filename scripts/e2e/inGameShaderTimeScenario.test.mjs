import { describe, expect, it } from 'vitest';
import { CLEAN_LOAD, fakeGate } from './gate.testkit.mjs';
import { checkInGameShaderTime, TIME_ZERO_RGB } from './inGameShaderTimeScenario.mjs';

const LATER = [64, 102, 191];
const LATEST = [128, 102, 127];

function failuresOf({ editor, game }) {
  const gate = fakeGate();
  checkInGameShaderTime(gate, { editor, game, diagnostics: CLEAN_LOAD });
  return gate.failures;
}

describe('checkInGameShaderTime', () => {
  it('passes an editor held at TIME 0 and a game whose TIME runs', () => {
    expect(failuresOf({ editor: [TIME_ZERO_RGB, TIME_ZERO_RGB], game: [LATER, LATEST] })).toEqual([]);
  });

  it('fails an editor whose TIME runs', () => {
    expect(failuresOf({ editor: [LATER, LATEST], game: [LATER, LATEST] })).toEqual([
      expect.stringContaining('hold TIME at 0'),
    ]);
  });

  it('fails a game whose TIME stands still', () => {
    expect(
      failuresOf({ editor: [TIME_ZERO_RGB, TIME_ZERO_RGB], game: [TIME_ZERO_RGB, TIME_ZERO_RGB] })
    ).toEqual([expect.stringContaining('TIME to run in the In-game view')]);
  });
});
