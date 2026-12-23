/** The hand-written part of a state file, with these rows in its three tables. */
export function stateText({ family = [], findings = [], checks = [] }) {
  return [
    '## Family',
    '| Case | Source | Covered by |',
    '| --- | --- | --- |',
    ...family,
    '## Review findings',
    '| Comment | Finding | Kind | Outcome | Proof |',
    '| --- | --- | --- | --- | --- |',
    ...findings,
    '## Checks',
    '| Kind | Check |',
    '| --- | --- |',
    ...checks,
  ].join('\n');
}
