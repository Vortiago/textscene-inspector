/** The draw order of a window that holds an inert clipping owner. */
import { describe, expect, it } from 'vitest';
import { collects, drawOrderOf, isIn, isOwnKey, windowIndexAt, type DrawStep } from './groupWindow';

describe('drawOrderOf', () => {
  it('adds no empty step when an inert owner starts at the span start', () => {
    const owner = {
      window: { own: 10, from: 10, to: 20 },
      behind: [{ from: 12, to: 13 }],
      holdsChildItems: false,
    };

    const steps = drawOrderOf(() => true, 10, 30, [owner]);

    expect(steps.map(({ from, to }) => [from, to])).toEqual([
      [12, 13],
      [10, 30],
    ]);
  });

  it('draws the child canvas items at an inert owner key after its behind children and before the others', () => {
    const owner = {
      window: { own: 19, from: 10, to: 20 },
      behind: [{ from: 10, to: 12 }],
      holdsChildItems: true,
    };

    const steps = drawOrderOf(() => true, 10, 20, [owner]);

    const keysOf = (step: DrawStep) =>
      [10, 11, 12, 15, 19].filter((key) => isIn(step, key) && step.admits(key));
    expect(steps.map(keysOf)).toEqual([[10, 11], [19], [12, 15]]);
  });

  it('draws an inert owner with no behind child and no child canvas items in one step', () => {
    const owner = { window: { own: 19, from: 10, to: 20 }, behind: [], holdsChildItems: false };

    expect(drawOrderOf(() => true, 10, 20, [owner])).toHaveLength(1);
  });

  it('draws the behind span of a nested owner before the span around it, each key once', () => {
    const outer = {
      window: { own: 10, from: 10, to: 30 },
      behind: [{ from: 12, to: 20 }],
      holdsChildItems: false,
    };
    const inner = {
      window: { own: 12, from: 12, to: 20 },
      behind: [{ from: 14, to: 16 }],
      holdsChildItems: false,
    };

    const steps = drawOrderOf(() => true, 10, 30, [inner, outer]);

    expect(steps.slice(0, 2).map(({ from, to }) => [from, to])).toEqual([
      [14, 16],
      [12, 20],
    ]);
    const drawsOf = (key: number) =>
      steps.filter((step) => key >= step.from && key < step.to && step.admits(key)).length;
    expect([14, 15, 17].map(drawsOf)).toEqual([1, 1, 1]);
  });
});

describe('collects', () => {
  const window = { own: 12, from: 10, to: 20 };

  it('takes the keys of the window except the owner key', () => {
    expect([9, 10, 11, 12, 13, 19, 20].map((key) => collects(window, key))).toEqual([
      false,
      true,
      true,
      false,
      true,
      true,
      false,
    ]);
    expect(isOwnKey(window, 12)).toBe(true);
    expect(isOwnKey(window, 13)).toBe(false);
  });
});

describe('windowIndexAt', () => {
  const windows = [{ window: { own: 2, from: 0, to: 5 } }, { window: { own: 12, from: 10, to: 20 } }];

  it('finds the window that holds a key, its owner key included', () => {
    expect([1, 2, 4, 12, 19].map((key) => windowIndexAt(windows, key))).toEqual([0, 0, 0, 1, 1]);
  });

  it('answers -1 between windows and past the last', () => {
    expect([-1, 5, 9, 20].map((key) => windowIndexAt(windows, key))).toEqual([-1, -1, -1, -1]);
  });
});
