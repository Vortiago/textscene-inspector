import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { REPO_ROOT } from '../repoRoot.mjs';

const workflow = parse(readFileSync(join(REPO_ROOT, '.github/workflows/bundle-size-comment.yml'), 'utf8'));
const check = workflow.jobs.comment.steps.find((step) => step.id === 'pull-request');

const MEASURED = 'a'.repeat(40);
const NEWER = 'b'.repeat(40);
const BASE = 'c'.repeat(40);

const hasJq = spawnSync('jq', ['--version']).status === 0;

// Every CI runner has jq. A developer's machine may not.
describe.skipIf(!hasJq && !process.env.CI)('the pull request a bundle size comment goes to', () => {
  /** A new folder for each test, which holds the measures and the answers of `gh`. */
  let dir;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'bundle-size-comment-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  /** The outputs of the step for a run of `MEASURED`, when `files` changed from there to `liveHead`. */
  function outputFor(liveHead, files) {
    mkdirSync(join(dir, 'head'));
    const measures = { number: 7, baseSha: BASE, baseRef: 'main' };
    writeFileSync(join(dir, 'head/pull-request.json'), JSON.stringify(measures));
    writeFileSync(join(dir, 'pull.json'), JSON.stringify({ head: { sha: liveHead } }));
    writeFileSync(join(dir, 'compare.json'), JSON.stringify({ files }));
    writeFileSync(join(dir, 'output'), '');
    const commands = `node() { command node "${REPO_ROOT}/$1"; }
    gh() {
      case "$2" in
        repos/o/r/pulls/7) file=pull.json ;;
        repos/o/r/compare/${MEASURED}...${liveHead}) file=compare.json ;;
        *) echo "unexpected gh $*" >&2; return 1 ;;
      esac
      jq -r "$4" "$file"
    }`;
    const env = { ...process.env, GITHUB_OUTPUT: 'output', REPOSITORY: 'o/r', HEAD_SHA: MEASURED };
    const { status, stderr } = spawnSync('bash', ['-e', '-c', `${commands}\n${check.run}`], {
      cwd: dir,
      env,
    });
    if (status !== 0) throw new Error(`expected the step to pass, got ${stderr}`);
    return readFileSync(join(dir, 'output'), 'utf8');
  }

  const COMMENTED = `number=7\nbase-sha=${BASE}\nbase-ref=main\n`;

  it('is the one whose head the run measured', () => {
    expect(outputFor(MEASURED, [])).toBe(COMMENTED);
  });

  it('is the one whose newer head adds documents alone, since no run measures that head', () => {
    expect(outputFor(NEWER, [{ filename: 'docs/development.md' }])).toBe(COMMENTED);
  });

  it.each([
    ['code', { filename: 'package.json' }],
    ['a document that was code', { filename: 'docs/a.md', previous_filename: 'package.json' }],
  ])('is none when the newer head adds %s, since its own run comments', (_, file) => {
    expect(outputFor(NEWER, [{ filename: 'docs/development.md' }, file])).toBe('');
  });
});
