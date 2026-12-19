import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, onTestFinished } from 'vitest';
import { parse } from 'yaml';

const workflow = parse(
  readFileSync(new URL('../../.github/workflows/claude-review.yml', import.meta.url), 'utf8')
);
const step = workflow.jobs.review.steps.find(({ name }) => name === 'Report review completion');

function report(contents, status, outcome = 'success') {
  const dir = mkdtempSync(join(tmpdir(), 'review-'));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'execution.json');
  const summary = join(dir, 'summary.md');
  if (contents !== undefined) writeFileSync(file, contents);
  const { stdout, status: exitCode } = spawnSync(process.execPath, ['-e', step.run], {
    cwd: dir,
    env: { EXECUTION_FILE: file, REVIEW_OUTCOME: outcome, GITHUB_STEP_SUMMARY: summary },
    encoding: 'utf8',
  });
  expect(stdout).toContain('TEXTSCENE_REVIEW=' + status);
  expect(exitCode).toBe(status === 'completed' ? 0 : 1);
  expect(readFileSync(summary, 'utf8')).toContain('Claude review — ' + status);
  return stdout;
}

const success = { type: 'result', subtype: 'success', is_error: false, num_turns: 2 };

it('uses the final result and fails the job on zero turns', () => {
  expect(step.if).toBe('always()');
  expect(step.shell).toBe('node {0}');
  report(JSON.stringify([success, { ...success, num_turns: 0 }]), 'missing');
});

it('takes a spent cost as proof of turns when the action reports zero turns', () => {
  report(JSON.stringify([{ ...success, num_turns: 0, total_cost_usd: 3.37 }]), 'completed');
});

it('fails the job on zero turns and no cost', () => {
  report(JSON.stringify([{ ...success, num_turns: 0, total_cost_usd: 0 }]), 'missing');
});

it('reports successful work and retains refused tool warnings', () => {
  const permission_denials = [{ tool_name: 'Read', tool_input: { path: 'REVIEW.md' } }];
  expect(report(JSON.stringify([{ ...success, permission_denials }]), 'completed')).toContain('REVIEW.md');
});

it.each([
  undefined,
  'broken',
  '[]',
  '{}',
  '[{"type":"result"}]',
  JSON.stringify([{ ...success, is_error: true }]),
])('keeps absent or inconclusive evidence unknown (%s)', (contents) => report(contents, 'unknown'));

it('does not call a failed action completed', () => {
  report(JSON.stringify([success]), 'unknown', 'failure');
});
