import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import { parse } from 'yaml';
import { REPO_ROOT } from '../repoRoot.mjs';

const workflow = parse(readFileSync(join(REPO_ROOT, '.github/workflows/labeler.yml'), 'utf8'));
const [lookup, labeler] = workflow.jobs.label.steps;

it('follows requests for the PR title workflow', () => {
  const trigger = parse(readFileSync(join(REPO_ROOT, '.github/workflows/pr-title.yml'), 'utf8'));
  expect(workflow.on).toEqual({ workflow_run: { workflows: [trigger.name], types: ['requested'] } });
});

it('restricts the job to pull request runs', () => {
  expect(workflow.jobs.label.if).toContain("github.event.workflow_run.event == 'pull_request'");
});

it('runs only the lookup and labeling steps', () => {
  expect(workflow.jobs.label.steps).toHaveLength(2);
});

it('pins the labeler to a commit', () => {
  expect(labeler.uses).toMatch(/^actions\/labeler@[a-f0-9]{40}$/);
});

it('syncs labels only for verified PR numbers', () => {
  const numbers = `steps.${lookup.id}.outputs.numbers`;
  expect(labeler.if).toBe(numbers);
  expect(labeler.with).toEqual({ 'pr-number': `\${{ ${numbers} }}`, 'sync-labels': true });
});

const branch = 'fix/topic+labels';
const pull = (number, id, ref = branch, sha = 'abc') => ({
  number,
  state: 'open',
  head: { repo: { id }, ref, sha },
});

function lookupNumbers(id, pages) {
  const run = {
    head_repository: { id, owner: { login: 'owner' } },
    head_branch: branch,
    head_sha: 'abc',
    pull_requests: [],
  };
  const execFileSync = vi.fn(() => JSON.stringify(pages));
  const appendFileSync = vi.fn();
  const modules = {
    'node:child_process': { execFileSync },
    'node:fs': { readFileSync: () => JSON.stringify({ workflow_run: run }), appendFileSync },
  };
  expect(lookup.shell).toBe('node {0}');
  runInNewContext(lookup.run, {
    require: (name) => modules[name],
    process: { env: { GITHUB_REPOSITORY: 'base/repo', GITHUB_OUTPUT: 'output' } },
  });
  expect(execFileSync).toHaveBeenCalledWith(
    'gh',
    expect.arrayContaining([
      'api',
      '--paginate',
      '--slurp',
      'GET',
      'repos/base/repo/pulls',
      'state=open',
      'head=owner:' + branch,
    ]),
    expect.anything()
  );
  return appendFileSync.mock.calls
    .map(([path, text]) => {
      expect(path).toBe('output');
      return text;
    })
    .join('');
}

describe('labeler workflow lookup', () => {
  it('finds a same-repository pull request', () => {
    expect(lookupNumbers(1, [[pull(3, 1)]])).toBe('numbers<<EOF_PR\n3\nEOF_PR\n');
  });

  it('finds all open PRs on a fork head across pages even without event PR numbers', () => {
    expect(lookupNumbers(9, [[pull(2, 9)], [pull(3, 9)]])).toBe('numbers<<EOF_PR\n2\n3\nEOF_PR\n');
  });

  it.each([
    ['a different repository', [pull(1, 1)]],
    ['a closed pull request', [{ ...pull(4, 9), state: 'closed' }]],
    ['a stale commit', [pull(1, 9, branch, 'old')]],
    ['another branch', [pull(2, 9, 'other')]],
    ['an empty result', []],
  ])('leaves the action disabled for %s', (_, page) => {
    expect(lookupNumbers(9, [page])).toBe('');
  });
});
