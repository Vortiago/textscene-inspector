import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import process from 'node:process';
import { describe, expect, it } from 'vitest';
import { trackedFiles } from '../githooks/changes.mjs';
import { REPO_ROOT } from '../repoRoot.mjs';
import { changeScope, EVERY_JOB } from './changeScope.mjs';
import { isDocument } from './docScope.mjs';

const DOCUMENT = 'docs/development.md';
const RENDERER = 'packages/textscene-core/src/r3f/TscnCanvas.tsx';
const MATERIAL = 'packages/textscene-core/src/shaders/material/renderModes.ts';

describe('changeScope', () => {
  it('leaves only the document jobs for a pull request that changes documents alone', () => {
    expect(changeScope('pull_request', [DOCUMENT, 'GLOSSARY.md'])).toEqual({
      visual: false,
      'godot-ref': false,
      'docs-only': true,
      'material-sweep': false,
    });
  });

  it('decides a pull request that changes a document and code by its code', () => {
    const code = changeScope('pull_request', [RENDERER]);
    expect(code).toEqual({ ...EVERY_JOB, 'godot-ref': false, 'material-sweep': false });
    expect(changeScope('pull_request', [DOCUMENT, RENDERER])).toEqual(code);
  });

  it.each(['.github/workflows/ci.yml', '.github/actions/setup/action.yml'])(
    'runs the jobs of every kind of change for %s, which defines the run',
    (path) => {
      expect(changeScope('pull_request', [DOCUMENT, path])).toEqual({
        ...EVERY_JOB,
        'material-sweep': false,
      });
    }
  );

  it('runs every job on a push to main, except the sweep that no input of it moved', () => {
    expect(changeScope('push', [DOCUMENT])).toEqual({ ...EVERY_JOB, 'material-sweep': false });
    expect(changeScope('push', [MATERIAL])).toEqual(EVERY_JOB);
  });

  it('runs every job on a manual run', () => {
    expect(changeScope('workflow_dispatch', [DOCUMENT])).toEqual(EVERY_JOB);
  });

  it.each(['pull_request', 'push', 'workflow_dispatch'])(
    'runs every job on a %s whose diff came back empty (edge case)',
    (event) => {
      expect(changeScope(event, [])).toEqual(EVERY_JOB);
    }
  );

  it('needs no golden run and no Godot run for any document of the repository', () => {
    const documents = trackedFiles().filter(isDocument);
    expect(documents.length).toBeGreaterThan(1000);
    expect(changeScope('pull_request', documents)).toMatchObject({ visual: false, 'godot-ref': false });
  });
});

describe('the script', () => {
  it('prints the outputs of a diff that git writes after the script has started', () => {
    const script = join(REPO_ROOT, 'scripts/ci/changeScope.mjs');
    const slowDiff = `(sleep 0.5; echo ${DOCUMENT}) | node "${script}"`;
    const env = { ...process.env, EVENT: 'pull_request' };
    const printed = execFileSync('bash', ['-c', slowDiff], { encoding: 'utf8', env, stdio: 'pipe' });
    expect(printed).toBe('visual=false\ngodot-ref=false\ndocs-only=true\nmaterial-sweep=false\n');
  });
});
