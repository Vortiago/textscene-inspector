import { describe, expect, it } from 'vitest';
import { CLEAN_LOAD, fakeGate } from './gate.testkit.mjs';
import { checkKeptPrograms, KEPT_PROGRAM_TOGGLES } from './keptProgramsScenario.mjs';

const KEPT = { freed: 0, compiled: 0 };

/** A run where every flip keeps its programs and shows the badge, with `flips` and `badges` over it. */
function runOf(flips = {}, badges = {}) {
  return Object.fromEntries(
    Object.entries(KEPT_PROGRAM_TOGGLES).map(([fixture, labels]) => [
      fixture,
      {
        flips: { ...Object.fromEntries(labels.map((label) => [label, KEPT])), ...flips[fixture] },
        badges: badges[fixture] ?? labels.map((label) => ({ label, wasShown: true })),
        diagnostics: CLEAN_LOAD,
      },
    ])
  );
}

function failuresOf(run) {
  const gate = fakeGate();
  checkKeptPrograms(gate, run);
  return gate.failures;
}

describe('checkKeptPrograms', () => {
  it('passes a run whose flips free and compile no program', () => {
    expect(failuresOf(runOf())).toEqual([]);
  });

  it('fails a flip off that frees a program', () => {
    const run = runOf({ 'unit-editor-helpers.tscn': { Grid: { freed: 1, compiled: 0 } } });

    expect(failuresOf(run)).toEqual([
      '[Kept programs] Grid off on unit-editor-helpers.tscn freed 1 programs, expected 0',
    ]);
  });

  it('fails a flip back on that compiles a program', () => {
    const run = runOf({ 'unit-collision-shapes-2d.tscn': { Collisions: { freed: 0, compiled: 2 } } });

    expect(failuresOf(run)).toEqual([
      '[Kept programs] Collisions on again on unit-collision-shapes-2d.tscn compiled 2 programs, expected 0',
    ]);
  });

  it('fails a flip the view draws with no update badge', () => {
    const run = runOf({}, { 'unit-collision-shapes-2d.tscn': [{ label: 'Collisions', wasShown: false }] });

    expect(failuresOf(run)).toEqual([
      '[Kept programs] Collisions on unit-collision-shapes-2d.tscn drew with no "Updating preview" badge',
    ]);
  });
});
