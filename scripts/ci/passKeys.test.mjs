import { describe, expect, it } from 'vitest';
import { passKeys } from './passKeys.mjs';

/** One `git ls-tree -r` line. */
const entry = (blob, path) => `100644 blob ${blob}\t${path}`;

const RENDERER = 'packages/textscene-core/src/r3f/TscnCanvas.tsx';
const TREE = [entry('a1', 'README.md'), entry('b1', RENDERER), entry('c1', 'scripts/a.test.mjs')];

/** The keys of `TREE` that stay the same after `change` replaces, adds or removes lines. */
function keptKeys(change) {
  const before = passKeys(TREE.join('\n'), 'main');
  const after = passKeys(change(TREE).join('\n'), 'main');
  return Object.keys(before).filter((name) => before[name] === after[name]);
}

const replace = (index, line) => (tree) => tree.with(index, line);

describe('passKeys', () => {
  it.each([
    ['a document changes', replace(0, entry('a2', 'README.md')), ['visual-key', 'code-key']],
    ['a document is added', (tree) => [...tree, entry('d1', 'docs/new.md')], ['visual-key', 'code-key']],
    ['a test changes, which no golden reads', replace(2, entry('c2', 'scripts/a.test.mjs')), ['visual-key']],
    ['a file the goldens render through changes', replace(1, entry('b2', RENDERER)), []],
    ['a rendering file is added', (tree) => [...tree, entry('d1', 'scenes/fixtures/unit-new.tscn')], []],
    ['a rendering file moves', replace(1, entry('b1', 'packages/textscene-core/src/r3f/Scene.tsx')), []],
    ['a rendering file turns executable', replace(1, entry('b1', RENDERER).replace('644', '755')), []],
    [
      'a README that a package ships changes',
      (tree) => [...tree, entry('d1', 'apps/a/README.md')],
      ['visual-key'],
    ],
  ])('keeps the keys of the inputs that stay the same when %s', (_, change, kept) => {
    expect(keptKeys(change)).toEqual(kept);
  });

  it('keeps the code pass of each base branch apart, and shares the golden pass', () => {
    const [main, stacked] = ['main', 'feature/a'].map((branch) => passKeys(TREE.join('\n'), branch));
    expect(stacked['code-key']).not.toBe(main['code-key']);
    expect(stacked['visual-key']).toBe(main['visual-key']);
  });

  it('gives each key as a SHA-256 in hex, safe in a cache key for a branch name with a comma', () => {
    const keys = Object.values(passKeys(TREE.join('\n'), 'fix/a,b'));
    for (const key of keys) expect(key).toMatch(/^[0-9a-f]{64}$/);
  });

  it('refuses an empty listing, whose key every broken checkout would share (edge case)', () => {
    expect(() => passKeys('', 'main')).toThrow('expected the listing of a git tree, got nothing');
  });

  it('refuses a missing base branch, for which all branches would share a pass (edge case)', () => {
    expect(() => passKeys(TREE.join('\n'), undefined)).toThrow('expected the name of the base branch');
  });
});
