import { describe, expect, it } from 'vitest';
import { CLEAN_LOAD, fakeGate } from './gate.testkit.mjs';
import { checkReopen } from './reopenScenario.mjs';

const OPENED_3D = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, -4, 1];
const LEFT_3D = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 3, 2, -9, 1];
const REOPENED = {
  opened3D: OPENED_3D,
  left3D: LEFT_3D,
  reopened3D: LEFT_3D,
  opened2D: 'translate(28px, 28px) scale(0.6)',
  left2D: 'translate(108px, 68px) scale(0.6)',
  reopened2D: 'translate(108px, 68px) scale(0.6)',
  diagnostics: CLEAN_LOAD,
};

function failuresOf(result) {
  const gate = fakeGate();
  checkReopen(gate, { ...REOPENED, ...result });
  return gate.failures;
}

describe('checkReopen', () => {
  it('passes scenes that reopen at the poses they were left at', () => {
    expect(failuresOf({})).toEqual([]);
  });

  it('fails a 3D scene that reopens at its opening pose', () => {
    expect(failuresOf({ reopened3D: OPENED_3D })).toHaveLength(1);
  });

  it('fails a 2D scene that reopens fitted to the frame', () => {
    expect(failuresOf({ reopened2D: REOPENED.opened2D })).toEqual([
      `[reopen] the 2D scene reopened at ${REOPENED.opened2D}, expected ${REOPENED.left2D}`,
    ]);
  });

  it('passes a 2D scene whose rebuilt pan differs from the left one in the last bits', () => {
    expect(failuresOf({ reopened2D: 'translate(108.00000000000001px, 68px) scale(0.6)' })).toEqual([]);
  });

  it('fails a navigation that moved nothing, which proves no reopen', () => {
    expect(failuresOf({ left3D: OPENED_3D, reopened3D: OPENED_3D })).toEqual([
      '[reopen] the 3D navigation did not move the editor camera',
    ]);
  });
});
