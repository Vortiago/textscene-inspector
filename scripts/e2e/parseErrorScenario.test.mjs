import { describe, expect, it } from 'vitest';
import { CLEAN_LOAD, fakeGate } from './gate.testkit.mjs';
import { checkParseError } from './parseErrorScenario.mjs';

/** A run whose view kept its zoom through the broken text. */
function passingRun() {
  return { opened: '49.9%', zoomed: '86.3%', sawParseError: true, fixed: '86.3%', diagnostics: CLEAN_LOAD };
}

function failuresOf(run) {
  const gate = fakeGate();
  checkParseError(gate, run);
  return gate.failures;
}

describe('checkParseError', () => {
  it('passes a view that keeps its zoom through the broken text', () => {
    expect(failuresOf(passingRun())).toEqual([]);
  });

  it('fails a view that opens again at its fit after the fix', () => {
    const run = { ...passingRun(), fixed: '49.9%' };
    expect(failuresOf(run)[0]).toContain('expected the 86.3% it had before the error');
  });

  it('fails a run whose broken text showed no parse error', () => {
    expect(failuresOf({ ...passingRun(), sawParseError: false })[0]).toContain('no parse error banner');
  });

  it('fails a run whose clicks did not zoom, as it proves nothing', () => {
    expect(failuresOf({ ...passingRun(), zoomed: '49.9%', fixed: '49.9%' })[0]).toContain('zoom clicks');
  });
});
