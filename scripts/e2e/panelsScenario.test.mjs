import { describe, expect, it } from 'vitest';
import { CLEAN_LOAD, fakeGate } from './gate.testkit.mjs';
import { checkPanels } from './panelsScenario.mjs';

const PLAYED = { hasTab: true, stopped: '0:00.00 / 0:02.00', playing: '0:00.35 / 0:02.00' };

const failuresOf = ({ animation = PLAYED, helpLabel = '3D viewport controls' } = {}) => {
  const gate = fakeGate();
  checkPanels(gate, { animation, helpLabel, diagnostics: CLEAN_LOAD });
  return gate.failures;
};

describe('checkPanels', () => {
  it('passes a played clip and an opened controls help', () => {
    expect(failuresOf()).toEqual([]);
  });

  it('fails a selection that shows no Animation tab', () => {
    expect(failuresOf({ animation: { hasTab: false, stopped: null, playing: null } })).toEqual([
      '[panels] selecting Scene/AnimationPlayer shows no Animation tab',
    ]);
  });

  it('fails a tab that opens part way through the clip', () => {
    const animation = { ...PLAYED, stopped: '0:00.50 / 0:02.00' };
    expect(failuresOf({ animation })).toEqual([
      '[panels] the Animation tab opens at 0:00.50 / 0:02.00, expected 0:00.00 /',
    ]);
  });

  it('fails a Play that leaves the timecode where it was', () => {
    const animation = { ...PLAYED, playing: PLAYED.stopped };
    expect(failuresOf({ animation })).toEqual([
      '[panels] Play leaves the timecode at 0:00.00 / 0:02.00, expected it to advance',
    ]);
  });

  it('fails a controls help that does not open', () => {
    expect(failuresOf({ helpLabel: null })).toEqual([
      '[panels] the controls help opens with null, expected "3D viewport controls"',
    ]);
  });
});
