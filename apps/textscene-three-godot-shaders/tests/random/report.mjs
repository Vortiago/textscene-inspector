import { hex } from '../../../../scripts/godot-probes/record.mjs';

/** Keep every lane, including those after the first mismatch. Reduction leaves this record unchanged. */
export function comparisonReport(run, entries, results) {
  const probes = {};
  for (const { program, actual, verdict } of results) {
    const { name } = program;
    probes[name] = {
      ...entries[name],
      transpilation: actual.error === undefined ? Array.from(actual.bits, hex) : actual,
      passed: verdict.passed,
      mismatches: verdict.mismatches,
      detail: verdict.detail,
    };
  }
  return { ...run, probes };
}
