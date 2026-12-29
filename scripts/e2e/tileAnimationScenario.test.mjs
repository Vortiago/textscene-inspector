import { describe, expect, it } from 'vitest';
import { CLEAN_LOAD, fakeGate } from './gate.testkit.mjs';
import { checkTileAnimation } from './tileAnimationScenario.mjs';

const RED = ['red', 'red'];
const GREEN = ['green', 'green'];
const BLUE = ['blue', 'blue'];
const PASSING = {
  initial: RED,
  playing: [RED, RED, GREEN],
  held: [GREEN, GREEN],
  game: [BLUE, RED],
  diagnostics: CLEAN_LOAD,
};

function failures(overrides = {}) {
  const gate = fakeGate();
  checkTileAnimation(gate, { ...PASSING, ...overrides });
  return gate.failures;
}

describe('checkTileAnimation', () => {
  it('accepts tiles that advance together and hold after disabling Play shaders', () => {
    expect(failures()).toEqual([]);
  });

  it('accepts a pause that lands on blue after the last green screenshot', () => {
    expect(failures({ held: [BLUE, BLUE, BLUE, BLUE] })).toEqual([]);
  });

  it('fails if the paused tiles change between non-opening frames', () => {
    expect(failures({ held: [GREEN, BLUE] })).toContainEqual(expect.stringContaining('hold'));
  });

  it('fails if the editor opens on a later frame', () => {
    expect(failures({ initial: GREEN })).toContainEqual(expect.stringContaining('open'));
  });

  it.each(['playing', 'game'])('fails a static %s view', (stage) => {
    const result = failures({ [stage]: PASSING.held });
    expect(result).toContainEqual(expect.stringContaining('advance'));
  });

  it('fails a SubViewport that lags the main canvas', () => {
    const result = failures({ playing: [RED, ['green', 'red']] });
    expect(result).toContainEqual(expect.stringContaining('SubViewport'));
  });

  it('fails if either square disappears', () => {
    expect(failures({ game: [GREEN, [null, null]] })).toContainEqual(expect.stringContaining('visible'));
  });

  it('fails if the tiles keep moving after disabling Play shaders', () => {
    expect(failures({ held: PASSING.playing })).toContainEqual(expect.stringContaining('hold'));
  });

  it('fails if disabling Play shaders resets the tiles to their opening frame', () => {
    expect(failures({ held: [RED, RED] })).toContainEqual(expect.stringContaining('hold'));
  });

  it('fails if the browser logs an error', () => {
    const diagnostics = { ...CLEAN_LOAD, consoleErrors: ['tile upload failed'] };
    expect(failures({ diagnostics })).toContainEqual(expect.stringContaining('tile upload failed'));
  });
});
