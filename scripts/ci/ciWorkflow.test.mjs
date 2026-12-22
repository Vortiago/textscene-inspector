import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { REPO_ROOT } from '../repoRoot.mjs';
import { changeScope } from './changeScope.mjs';

const { jobs } = parse(readFileSync(join(REPO_ROOT, '.github/workflows/ci.yml'), 'utf8'));
const EVERY_JOB = Object.keys(jobs);
const DOCUMENT_JOBS = ['changes', 'image', 'static', 'godot-templates', 'ci-ok'];

const DOCUMENT = 'docs/development.md';
const RENDERER = 'packages/textscene-core/src/r3f/TscnCanvas.tsx';

const STATUS_TERMS = { 'always()': true, '!cancelled()': true };

/** Whether one term of a job's `if` holds, given the `needs` context of the job. */
function holds(term, needs) {
  if (term in STATUS_TERMS) return STATUS_TERMS[term];
  const comparison = /^needs\.([\w-]+)\.(?:(result)|outputs\.([\w-]+)) (==|!=) '([^']*)'$/.exec(term);
  if (!comparison) throw new Error(`expected a term this test reads in an \`if\` of ci.yml, got ${term}`);
  const [, job, result, output, operator, value] = comparison;
  const actual = result ? needs[job].result : (needs[job].outputs[output] ?? '');
  return (actual === value) === (operator === '==');
}

/** The `needs` context of the CI gate when each job that runs passes. */
function needsAfter(event, changedPaths) {
  const scope = Object.entries(changeScope(event, changedPaths)).map(([name, value]) => [name, `${value}`]);
  const results = { changes: { result: 'success', outputs: Object.fromEntries(scope) } };
  const visit = (name) => {
    if (results[name]) return;
    const needs = [jobs[name].needs ?? []].flat();
    needs.forEach(visit);
    const terms = (jobs[name].if ?? '').split('&&').map((term) => term.trim());
    // GitHub skips a job after a skipped one, unless its `if` calls a status function.
    const ignoresSkips = terms.some((term) => term in STATUS_TERMS);
    const runs =
      (ignoresSkips || needs.every((need) => results[need].result === 'success')) &&
      terms.every((term) => term === '' || holds(term, results));
    results[name] = { result: runs ? 'success' : 'skipped', outputs: {} };
  };
  EVERY_JOB.forEach(visit);
  return results;
}

/** The jobs that run for a change, in the order of the workflow. */
function jobsFor(event, changedPaths) {
  const results = needsAfter(event, changedPaths);
  return EVERY_JOB.filter((name) => results[name].result === 'success');
}

/** The commands the static job runs for a change. */
function staticCommands(event, changedPaths) {
  const needs = needsAfter(event, changedPaths);
  return jobs.static.steps
    .filter((step) => step.run && (step.if === undefined || holds(step.if, needs)))
    .map((step) => step.run);
}

describe('the jobs of a CI run', () => {
  it('are the document jobs for a pull request that changes documents alone', () => {
    expect(jobsFor('pull_request', [DOCUMENT, 'GLOSSARY.md'])).toEqual(DOCUMENT_JOBS);
  });

  it('are every job but the real-Godot tests for a renderer change, with or without a document', () => {
    const codeJobs = EVERY_JOB.filter((name) => name !== 'godot-ref');
    expect(jobsFor('pull_request', [RENDERER])).toEqual(codeJobs);
    expect(jobsFor('pull_request', [DOCUMENT, RENDERER])).toEqual(codeJobs);
  });

  it.each([
    ['a change to the workflow beside a document', 'pull_request', [DOCUMENT, '.github/workflows/ci.yml']],
    ['a diff that came back empty', 'pull_request', []],
    ['a document pushed to main', 'push', [DOCUMENT]],
    ['a manual run', 'workflow_dispatch', [DOCUMENT]],
  ])('are every job for %s', (_, event, changedPaths) => {
    expect(jobsFor(event, changedPaths)).toEqual(EVERY_JOB);
  });

  it('check documents alone with the document tests, and without format, lint and type checks', () => {
    const everyCommand = staticCommands('push', [DOCUMENT]);
    const forDocuments = staticCommands('pull_request', [DOCUMENT]);
    expect(everyCommand.filter((command) => !forDocuments.includes(command))).toEqual([
      'pnpm format:check',
      'pnpm lint',
      'pnpm type-check:all',
      'pnpm type-check:tests',
    ]);
    expect(forDocuments.filter((command) => !everyCommand.includes(command))).toEqual([
      'pnpm --filter @textscene/core build',
      'pnpm test:documents',
    ]);
  });
});

const hasJq = spawnSync('jq', ['--version']).status === 0;

// Every CI runner has jq. A developer's machine may not.
describe.skipIf(!hasJq && !process.env.CI)('the CI gate', () => {
  const gate = jobs['ci-ok'].steps[0];

  /** The jobs the gate names as failed, or nothing when it passes. */
  function failedJobs(needs) {
    const gated = Object.fromEntries(jobs['ci-ok'].needs.map((name) => [name, needs[name]]));
    const env = { ...process.env, NEEDS: JSON.stringify(gated) };
    const { status, stdout, error } = spawnSync('bash', ['-e', '-c', gate.run], { encoding: 'utf8', env });
    if (error) throw error;
    return status === 0 ? undefined : /did not pass: (.*)/.exec(stdout)?.[1];
  }

  it('needs every other job', () => {
    expect([...jobs['ci-ok'].needs, 'ci-ok'].sort()).toEqual([...EVERY_JOB].sort());
  });

  it.each([
    ['documents alone', [DOCUMENT]],
    ['code', [RENDERER]],
  ])('passes a pull request that changes %s when each job that ran passed', (_, changedPaths) => {
    expect(failedJobs(needsAfter('pull_request', changedPaths))).toBeUndefined();
  });

  it('fails a change to documents alone when the static job failed or was skipped', () => {
    const needs = needsAfter('pull_request', [DOCUMENT]);
    expect(failedJobs({ ...needs, static: { result: 'failure' } })).toBe('static (failure)');
    expect(failedJobs({ ...needs, static: { result: 'skipped' } })).toBe('static (skipped)');
  });

  it('fails a code change when a job was skipped that the change did not rule out', () => {
    const needs = needsAfter('pull_request', [RENDERER]);
    const skipped = { result: 'skipped' };
    expect(failedJobs({ ...needs, unit: skipped, 'visual-regression': skipped })).toBe(
      'unit (skipped), visual-regression (skipped)'
    );
  });

  it('fails a change to documents alone when a job it rules out ran and failed', () => {
    const needs = needsAfter('pull_request', [DOCUMENT]);
    expect(failedJobs({ ...needs, unit: { result: 'failure' } })).toBe('unit (failure)');
  });
});
