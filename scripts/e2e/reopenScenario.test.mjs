import { describe, expect, it } from 'vitest';
import { CLEAN_LOAD, fakeGate } from './gate.testkit.mjs';
import { checkReopen } from './reopenScenario.mjs';
import { formatFrameView } from './stage2D.mjs';

const OPENED_3D = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, -4, 1];
const LEFT_3D = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 3, 2, -9, 1];
const REOPENED = {
  opened3D: OPENED_3D,
  left3D: LEFT_3D,
  reopened3D: LEFT_3D,
  opened2D: { x: 28, y: 28, zoom: 0.6 },
  left2D: { x: 108, y: 68, zoom: 0.6 },
  reopened2D: { x: 108, y: 68, zoom: 0.6 },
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
      `[reopen] the 2D scene reopened at ${formatFrameView(REOPENED.opened2D)}, expected ${formatFrameView(REOPENED.left2D)}`,
    ]);
  });

  it('passes a 2D scene whose rebuilt pan differs from the left one in the last bits', () => {
    expect(failuresOf({ reopened2D: { x: 108.00000000000001, y: 68, zoom: 0.6 } })).toEqual([]);
  });

  it('fails a navigation that moved nothing, which proves no reopen', () => {
    expect(failuresOf({ left3D: OPENED_3D, reopened3D: OPENED_3D })).toEqual([
      '[reopen] the 3D navigation did not move the editor camera',
    ]);
  });
});
