import { describe, expect, it } from 'vitest';
import { CLEAN_LOAD, fakeGate } from './gate.testkit.mjs';
import { checkSettleTriggers, MAX_CHANGED_PIXELS, TRIGGERS } from './settleTriggersScenario.mjs';

function runWith({ changed = {}, unmoved = [] } = {}) {
  const pixels = Object.fromEntries(TRIGGERS.map(({ name }) => [name, changed[name] ?? 0]));
  return { changed: pixels, unmoved, diagnostics: CLEAN_LOAD };
}

function failuresOf(run) {
  const gate = fakeGate();
  checkSettleTriggers(gate, run);
  return gate.failures;
}

describe('checkSettleTriggers', () => {
  it('passes when no frame after a settled one changes it', () => {
    expect(failuresOf(runWith())).toEqual([]);
  });

  it('fails a trigger whose later frame changed the settled shot', () => {
    const failures = failuresOf(runWith({ changed: { resize: MAX_CHANGED_PIXELS + 1 } }));
    expect(failures).toEqual([
      expect.stringContaining('[settle triggers] resize: a frame after the settled one'),
    ]);
  });

  it('accepts the few edge pixels the compositor moves', () => {
    expect(failuresOf(runWith({ changed: { 'scene swap': MAX_CHANGED_PIXELS } }))).toEqual([]);
  });

  it('fails a trigger that left the view as it was, which proves nothing', () => {
    expect(failuresOf(runWith({ unmoved: ['text edit'] }))).toEqual([
      '[settle triggers] text edit: the view did not change',
    ]);
  });
});
