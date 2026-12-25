import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { gitRepository } from './githooks/gitRepository.testkit.mjs';
import { fetchShallowPaths } from './vendor-git.mjs';

/** A repository whose tag `v1` holds each of `paths`, with its own path as the text. */
function taggedRepository(paths) {
  const { dir, git, commit } = gitRepository();
  for (const path of paths) {
    mkdirSync(join(dir, dirname(path)), { recursive: true });
    commit(path, path);
  }
  git('tag', 'v1');
  return { url: dir, git };
}

describe('fetchShallowPaths', () => {
  let dest;
  beforeEach(() => {
    dest = mkdtempSync(join(tmpdir(), 'vendor-git-'));
  });
  afterEach(() => rmSync(dest, { recursive: true, force: true }));

  it('writes the listed files alone, not a file of the same name in another folder', () => {
    const { url } = taggedRepository([
      'version.py',
      'shaders/sky.glsl',
      'shaders/fog.glsl',
      'misc/version.py',
    ]);
    fetchShallowPaths(url, 'v1', dest, ['version.py', 'shaders/sky.glsl']);
    expect(readdirSync(dest, { recursive: true }).sort()).toEqual([
      'shaders',
      join('shaders', 'sky.glsl'),
      'version.py',
    ]);
    expect(readFileSync(join(dest, 'shaders/sky.glsl'), 'utf8')).toBe('shaders/sky.glsl');
  });

  it('asks for the text of no other file, so a repository that lost one still serves the list', () => {
    const { url, git } = taggedRepository(['version.py', 'shaders/fog.glsl']);
    git('config', 'uploadpack.allowFilter', 'true');
    const fog = git('rev-parse', 'v1:shaders/fog.glsl');
    rmSync(join(url, '.git/objects', fog.slice(0, 2), fog.slice(2)));
    fetchShallowPaths(url, 'v1', dest, ['version.py']);
    expect(readdirSync(dest)).toEqual(['version.py']);
  });

  it('names the ref, the repository and the error of git when the fetch fails', () => {
    const { url } = taggedRepository(['version.py']);
    expect(() => fetchShallowPaths(url, 'v2', dest, ['version.py'])).toThrow(
      new RegExp(`expected to fetch v2 from ${RegExp.escape(url)}, got: .*couldn't find remote ref v2`, 's')
    );
  });
});
