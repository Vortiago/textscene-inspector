import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { REPO_ROOT } from '../repoRoot.mjs';
import { changedPathsOf, isDocsOnly } from './docScope.mjs';

const { jobs } = parse(readFileSync(join(REPO_ROOT, '.github/workflows/ci.yml'), 'utf8'));

describe('isDocsOnly', () => {
  it('is true when every changed file is a document', () => {
    const paths = [
      'GLOSSARY.md',
      'docs/adr/0001-unified-slice-react-free-linter.md',
      'docs/comparison/images/complex-2d-gui-godot.png',
      'docs/comparison/images/complex-2d-gui.mode',
      'packages/textscene-core/src/nodes/2d/line2d/comparison.md',
      'scripts/perf/README.md',
      '.claude/skills/fix-issue/SKILL.md',
    ];
    expect(isDocsOnly(changedPathsOf(`${paths.join('\n')}\n`))).toBe(true);
  });

  it.each([
    ['code', 'packages/textscene-core/src/index.ts'],
    ['the CI workflow', '.github/workflows/ci.yml'],
    ['code beside the documents', 'docs/comparison/build.mjs'],
    ['a README that a published app ships', 'apps/textscene-vscode/README.md'],
    ['the notices that the packages ship', 'THIRD-PARTY-NOTICES.md'],
    ['a file of a scene folder', 'scenes/fixtures/README.md'],
    ['a file no pattern names', 'tools/notes.txt'],
  ])('is false when one file beside a document is %s', (_, path) => {
    expect(isDocsOnly(['GLOSSARY.md', path])).toBe(false);
  });

  it('is false for an empty diff, which is more likely a broken checkout (edge case)', () => {
    expect(isDocsOnly(changedPathsOf('\n'))).toBe(false);
  });
});

describe('a pull request of documents', () => {
  const DOCUMENT_JOBS = ['changes', 'image', 'godot-templates', 'static', 'unit', 'ci-ok'];
  const [gate] = jobs['ci-ok'].steps;
  // Every CI runner has jq. A developer's machine may not.
  const itWithJq = it.skipIf(!process.env.CI && spawnSync('jq', ['--version']).status !== 0);

  /** The exit code of the gate when `skipped` were skipped and every other job passed. */
  function gateStatus(docsOnly, skipped) {
    const needs = Object.fromEntries(jobs['ci-ok'].needs.map((name) => [name, { result: 'success' }]));
    for (const name of skipped) needs[name].result = 'skipped';
    needs.changes.outputs = { visual: 'true', 'godot-ref': 'true', 'docs-only': docsOnly };
    const env = { ...process.env, NEEDS: JSON.stringify(needs) };
    return spawnSync('bash', ['-e', '-c', gate.run], { env }).status;
  }

  it('is found from a diff that lists the old path of a move, so code moved into docs/ is none', () => {
    const { run } = jobs.changes.steps.find((step) => step.id === 'docs-only');
    expect(run).toContain('git diff --no-renames --name-only HEAD^1 HEAD | node scripts/ci/docScope.mjs');
  });

  const otherJobs = Object.keys(jobs).filter((name) => !DOCUMENT_JOBS.includes(name));

  it.each(otherJobs)('skips %s, itself or through a job it needs', (name) => {
    const skips = (job) =>
      /docs-only != 'true'|outputs\.visual == 'true'/.test(jobs[job].if) ||
      (!/cancelled|always/.test(jobs[job].if) && [jobs[job].needs ?? []].flat().some(skips));
    expect(skips(name)).toBe(true);
  });

  itWithJq('passes the gate with those jobs skipped', () => {
    expect(gateStatus('true', otherJobs)).toBe(0);
  });

  itWithJq.each(['static', 'unit'])('fails the gate when %s was skipped', (name) => {
    expect(gateStatus('true', [name])).toBe(1);
  });

  itWithJq('is the only one whose gate accepts them: a skipped build fails a pull request with code', () => {
    expect(gateStatus('false', ['build'])).toBe(1);
  });
});
