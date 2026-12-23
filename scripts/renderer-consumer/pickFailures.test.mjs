import { describe, expect, it } from 'vitest';
import { pickFailures } from './pickFailures.mjs';

const PASSING = {
  drawnInk: { '3D': 25_000, '2D': 18_000, 'in-game': 18_000 },
  unselected: 0,
  onCube: { picks: ['/root/Root/Cube'], outline: 400 },
  onNothing: { picks: [null], outline: 0 },
  hostSelected: 400,
  onNothingHostOwned: { picks: [null], outline: 400 },
  on2D: { picks: ['/root/Root/Hud/Panel'], outline: 0 },
  onInGame: { picks: [], outline: 0 },
};

const failuresOf = (results) => pickFailures({ results: { ...PASSING, ...results }, errors: [] });

describe('pickFailures', () => {
  it('passes a view that picked the cube, nothing, the panel in 2D, and took no click In-game', () => {
    expect(failuresOf({})).toEqual([]);
  });

  it.each([
    ['3D', 2000],
    ['2D', 5000],
    ['in-game', 5000],
  ])('fails the %s mode when it never drew, which its clicks do not show', (mode, floor) => {
    expect(failuresOf({ drawnInk: { ...PASSING.drawnInk, [mode]: 0 } })).toEqual([
      `pick: ${mode}: expected at least ${floor} drawn pixels, got 0`,
    ]);
  });

  it('fails a click on nothing that kept the outline of the view’s own selection', () => {
    expect(failuresOf({ onNothing: { picks: [null], outline: 400 } })).toEqual([
      'pick: a click on nothing: expected under 100 outline pixels, got 400',
    ]);
  });

  it('fails a click on nothing that dropped the host’s selected node', () => {
    expect(failuresOf({ onNothingHostOwned: { picks: [null], outline: 0 } })).toEqual([
      'pick: a click on nothing beside the host’s selected cube: expected at least 100 outline pixels, got 0',
    ]);
  });

  it('fails a click in the 2D mode that missed the panel under it', () => {
    expect(failuresOf({ on2D: { picks: [null], outline: 0 } })).toEqual([
      'pick: a click in the 2D mode: expected onSelect to hear ["/root/Root/Hud/Panel"], got [null]',
    ]);
  });
});
