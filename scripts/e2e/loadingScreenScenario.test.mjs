import { describe, expect, it } from 'vitest';
import { CLEAN_LOAD, fakeGate } from './gate.testkit.mjs';
import { checkLoadingScreen } from './loadingScreenScenario.mjs';

const SHOWN = {
  seen: {
    wasShown: true,
    color: 'rgb(0, 128, 255)',
    image: 256,
    indicator: { file: 'unit-boot-splash.tscn', centered: true, belowCenter: true },
  },
  isAttached: false,
  diagnostics: CLEAN_LOAD,
};

function failuresOf(result) {
  const gate = fakeGate();
  checkLoadingScreen(gate, { ...SHOWN, ...result });
  return gate.failures;
}

describe('checkLoadingScreen', () => {
  it('passes a screen in the splash colour and image that leaves at the first whole frame', () => {
    expect(failuresOf({})).toEqual([]);
  });

  it('fails a load that never showed the screen', () => {
    expect(failuresOf({ seen: { wasShown: false, color: null, image: null } })).toHaveLength(2);
  });

  it("fails a screen in Godot's default colour", () => {
    expect(failuresOf({ seen: { ...SHOWN.seen, color: 'rgb(36, 36, 36)' } })).toHaveLength(1);
  });

  it('fails a screen still shown after the first whole frame', () => {
    expect(failuresOf({ isAttached: true })).toHaveLength(1);
  });

  it.each([{ centered: false }, { belowCenter: false }, { file: 'old.tscn' }])(
    'fails a misplaced status or stale file name %j',
    (change) => {
      const indicator = { ...SHOWN.seen.indicator, ...change };
      expect(failuresOf({ seen: { ...SHOWN.seen, indicator } })).toHaveLength(1);
    }
  );
});
