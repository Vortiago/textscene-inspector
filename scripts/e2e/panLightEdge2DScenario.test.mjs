import { describe, expect, it } from 'vitest';
import { fakeGate } from './gate.testkit.mjs';
import { checkPanLightEdge2D, sweepPairs } from './panLightEdge2DScenario.mjs';

/** Shots whose `png` is a label: two shots differ in one pixel when their labels differ. */
const labelDiffer = (a, b) => (a === b ? 0 : 1);

/** A sweep out to 72 px and back, each frame drawn as `drawnAt` gives for its index and offset. */
function sweep(drawnAt) {
  const offsets = [
    6, 12, 18, 24, 30, 36, 42, 48, 54, 60, 66, 72, 66, 60, 54, 48, 42, 36, 30, 24, 18, 12, 6, 0,
  ];
  return offsets.map((offset, index) => ({ offset, png: drawnAt(index, offset) }));
}

/** Green is on the floor until the view passes 45 px. */
const lightsAt = (offset) => (offset > 45 ? 'without green' : 'with green');

function failuresOf(sweeps) {
  const gate = fakeGate();
  checkPanLightEdge2D(gate, { sweeps }, labelDiffer);
  return gate.failures;
}

describe('sweepPairs', () => {
  it('pairs each offset drawn out and back', () => {
    const pairs = sweepPairs(
      sweep((_index, offset) => lightsAt(offset)),
      labelDiffer
    );
    expect(pairs.map(({ offset }) => offset)).toEqual([6, 12, 18, 24, 30, 36, 42, 48, 54, 60, 66]);
  });
});

describe('checkPanLightEdge2D', () => {
  it('passes a sweep whose every frame draws the lights of its own view', () => {
    expect(failuresOf({ translated: sweep((_index, offset) => lightsAt(offset)) })).toEqual([]);
  });

  it('fails each frame that draws the lights of the frame before', () => {
    const offsets = sweep((_index, offset) => offset);
    const lagged = sweep((index) => lightsAt(index === 0 ? 0 : offsets[index - 1].png));
    expect(failuresOf({ classic: lagged })).toEqual([
      '[pan light edge 2D, classic] at offset 42 px the frame out and the frame back differ in 1 px: ' +
        'a frame drew the lights of the frame before',
      '[pan light edge 2D, classic] at offset 48 px the frame out and the frame back differ in 1 px: ' +
        'a frame drew the lights of the frame before',
    ]);
  });

  it('fails a sweep that never moves a light across the view edge', () => {
    expect(failuresOf({ translated: sweep(() => 'with green') })).toEqual([
      '[pan light edge 2D, translated] the sweep drew the same frame at both ends, ' +
        'so it never moved a light across the view edge',
    ]);
  });
});
