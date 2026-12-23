import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { onTestFinished } from 'vitest';
import { gitEnvironmentFor } from '../vendor-git.mjs';

/** The environment of `git` for `dir`, with none of the settings of the person who runs the test. */
function plainEnvironmentFor(dir) {
  const env = { ...gitEnvironmentFor(dir), GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
  delete env.GIT_CONFIG_PARAMETERS;
  delete env.GIT_CONFIG_COUNT;
  return env;
}

/**
 * A repository in a temporary folder on the branch `main`, with `git` bound to it. The test's end removes it.
 *
 * @canonical A temporary git repository for a test
 */
export function gitRepository() {
  const dir = mkdtempSync(join(tmpdir(), 'git-repository-'));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const env = plainEnvironmentFor(dir);
  const git = (...args) =>
    execFileSync('git', ['-C', dir, '-c', 'core.hooksPath=/dev/null', ...args], {
      encoding: 'utf8',
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trimEnd();
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'test@example.invalid');
  git('config', 'user.name', 'test');
  const commit = (file, text = `export const name = '${file}';\n`) => {
    writeFileSync(join(dir, file), text);
    git('add', '.');
    git('commit', '-q', '-m', file);
    return git('rev-parse', 'HEAD');
  };
  return { dir, env, git, commit };
}
