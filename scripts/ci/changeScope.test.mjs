import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import process from 'node:process';
import { describe, expect, it } from 'vitest';
import { trackedFiles } from '../githooks/changes.mjs';
import { REPO_ROOT } from '../repoRoot.mjs';
import { changeScope as scopeOf, EVERY_JOB } from './changeScope.mjs';
import { isDocument } from './docScope.mjs';
import { reachesGodotTests } from './godotRefScope.mjs';
import { isSweepInput } from './materialScope.mjs';
import { rendersGoldens } from './visualScope.mjs';

const DOCUMENT = 'docs/development.md';
const RENDERER = 'packages/textscene-core/src/r3f/TscnCanvas.tsx';
const MATERIAL = 'packages/textscene-core/src/shaders/material/renderModes.ts';

const DOCUMENTS_ALONE = { visual: false, 'godot-ref': false, 'docs-only': true, 'material-sweep': false };

const changeScope = (event, changedPaths, codePassed = false) => scopeOf({ event, changedPaths, codePassed });

describe('changeScope', () => {
  it('leaves only the document jobs for a pull request that changes documents alone', () => {
    expect(changeScope('pull_request', [DOCUMENT, 'GLOSSARY.md'])).toEqual(DOCUMENTS_ALONE);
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

  it.each(['pull_request', 'push'])(
    'leaves only the document jobs for a %s whose code already passed, beside other documents',
    (event) => {
      expect(changeScope(event, [DOCUMENT, RENDERER], true)).toEqual(DOCUMENTS_ALONE);
    }
  );

  it.each(['pull_request', 'push'])(
    'sweeps for a %s that changes a sweep input, since code can pass without the sweep',
    (event) => {
      expect(changeScope(event, [MATERIAL], true)).toMatchObject({
        'docs-only': false,
        'material-sweep': true,
      });
    }
  );

  it('runs every job on a manual run, for code that passed too', () => {
    expect(changeScope('workflow_dispatch', [DOCUMENT], true)).toEqual(EVERY_JOB);
  });

  it.each(['pull_request', 'push', 'workflow_dispatch'])(
    'runs every job on a %s whose diff came back empty (edge case)',
    (event) => {
      expect(changeScope(event, [])).toEqual(EVERY_JOB);
    }
  );

  it.each([rendersGoldens, reachesGodotTests, isSweepInput])(
    'leaves out no job that reads a document of the repository: $name',
    (isInput) => {
      const documents = trackedFiles().filter(isDocument);
      expect(documents.length).toBeGreaterThan(1000);
      expect(documents.filter(isInput)).toEqual([]);
    }
  );
});

describe('the script', () => {
  it('reads the cache hit of the code pass, which is empty when no lookup ran', () => {
    const script = join(REPO_ROOT, 'scripts/ci/changeScope.mjs');
    const docsOnly = (hit) =>
      execFileSync('node', [script], {
        encoding: 'utf8',
        env: { ...process.env, EVENT: 'push', CODE_PASSED: hit },
        input: RENDERER,
        stdio: 'pipe',
      }).includes('docs-only=true');
    expect(['true', 'false', ''].map(docsOnly)).toEqual([true, false, false]);
  });

  it('prints the outputs of a diff that git writes after the script has started', () => {
    const script = join(REPO_ROOT, 'scripts/ci/changeScope.mjs');
    const slowDiff = `(sleep 0.5; echo ${DOCUMENT}) | node "${script}"`;
    const env = { ...process.env, EVENT: 'pull_request', CODE_PASSED: '' };
    const printed = execFileSync('bash', ['-c', slowDiff], { encoding: 'utf8', env, stdio: 'pipe' });
    expect(printed).toBe('visual=false\ngodot-ref=false\ndocs-only=true\nmaterial-sweep=false\n');
  });
});
