import { describe, expect, it } from 'vitest';
import { CLEAN_LOAD, fakeGate } from './gate.testkit.mjs';
import { checkClickTravel, measureClickTravel } from './clickTravelScenario.mjs';
import { LOCKED_PICK, OPEN_PICK } from './instanceClickScenario.mjs';

const CENTRES = { left: { x: 1, y: 1 }, right: { x: 8, y: 2 } };
const PASSING = {
  emptySpot: { x: 12, y: 12 },
  onBox: [OPEN_PICK],
  onNothing: [],
  onOtherBox: [LOCKED_PICK],
  dragOnNothing: [LOCKED_PICK],
  dragBackOnBox: [LOCKED_PICK],
  altClickOnBox: [LOCKED_PICK],
  offBoxEdge: [OPEN_PICK],
};

function failuresOf(run) {
  const gate = fakeGate();
  checkClickTravel(gate, { centres: CENTRES, diagnostics: CLEAN_LOAD, ...PASSING, ...run });
  return gate.failures;
}

describe('checkClickTravel', () => {
  it('passes picks and clears within the click travel, and a drag that keeps the selection', () => {
    expect(failuresOf({})).toEqual([]);
  });

  it('fails a click on nothing within the click travel that keeps the selection', () => {
    expect(failuresOf({ onNothing: [OPEN_PICK] })).toEqual([
      `[click travel] a click on nothing that moves 8 px selects [${OPEN_PICK}], expected []`,
    ]);
  });

  it('fails a run that found no corner free of overlays', () => {
    expect(failuresOf({ emptySpot: null })).toEqual([
      '[click travel] an overlay covers every corner of the canvas, so no click on nothing was made',
    ]);
  });

  it('fails a click on a box within the click travel that picks nothing', () => {
    expect(failuresOf({ onOtherBox: [] })).toEqual([
      `[click travel] a click on a box that moves 8 px selects [], expected [${LOCKED_PICK}]`,
    ]);
  });

  it('fails a drag that clears the selection', () => {
    expect(failuresOf({ dragOnNothing: [] })).toEqual([
      `[click travel] a drag of 20 px from nothing selects [], expected [${LOCKED_PICK}]`,
    ]);
  });

  it('fails a drag from a box that returns to its press and picks the box', () => {
    expect(failuresOf({ dragBackOnBox: [OPEN_PICK] })).toEqual([
      `[click travel] a drag of 20 px from a box and back selects [${OPEN_PICK}], expected [${LOCKED_PICK}]`,
    ]);
  });

  it('fails an Alt click that picks the box', () => {
    expect(failuresOf({ altClickOnBox: [OPEN_PICK] })).toEqual([
      `[click travel] an Alt click on a box selects [${OPEN_PICK}], expected [${LOCKED_PICK}]`,
    ]);
  });

  it('fails a click from a box edge that picks by its release off the box', () => {
    expect(failuresOf({ offBoxEdge: [] })).toEqual([
      "[click travel] a click from a box's edge that moves 8 px off it selects [], expected [" +
        OPEN_PICK +
        ']',
    ]);
  });

  it('fails a view that draws no box to click', () => {
    expect(failuresOf({ centres: null })).toEqual([
      '[click travel] the view draws no red box, so no click was made',
    ]);
  });
});

describe('measureClickTravel', () => {
  it('names the corner the click on nothing pressed', () => {
    expect(measureClickTravel(PASSING)).toContain('nothing at (12, 12) | box: [');
  });

  it('names a run that found no corner free of overlays', () => {
    expect(measureClickTravel({ emptySpot: null })).toBe(
      'click travel  no corner free of overlays, so no click was made'
    );
  });
});
