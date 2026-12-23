import { describe, expect, it } from 'vitest';
import {
  git,
  holdsCommit,
  isAncestor,
  parseNameStatus,
  planForFiles,
  readAt,
  treeHolds,
} from './changes.mjs';
import { gitRepository } from './gitRepository.testkit.mjs';
import { STATIC_GATE } from './prePushPlan.mjs';

const IMPORT_SWEEP = 'packages/textscene-core/src/linter/baseChainImport.test.ts';
const REGISTRY_SWEEP = 'packages/textscene-core/src/linter/nonFiniteInts.test.ts';
const THEME_SWEEP =
  'packages/textscene-core/src/r3f/controls/native/defaultThemeFallback.conformance.test.ts';
const REPOSITORY_SWEEP = 'packages/textscene-core/src/r3f/programEdit/shaderTextSpliceConformance.test.ts';

/** The test files the plan's one vitest run takes. */
const testRunOf = (plan) =>
  plan.find((command) => command.slice(0, 4).join(' ') === 'pnpm exec vitest run')?.slice(4) ?? [];

describe('parseNameStatus', () => {
  it('splits the added and modified paths from the deleted ones', () => {
    expect(parseNameStatus('A\tsrc/new.ts\nM\tREADME.md\nD\tsrc/old.ts')).toEqual({
      changed: ['src/new.ts', 'README.md'],
      deleted: ['src/old.ts'],
    });
  });

  it('returns no paths for empty output', () => {
    expect(parseNameStatus('')).toEqual({ changed: [], deleted: [] });
  });

  it('keeps a path that holds a space', () => {
    expect(parseNameStatus('M\tdocs/a b.md')).toEqual({ changed: ['docs/a b.md'], deleted: [] });
  });
});

describe('planForFiles', () => {
  it('runs the tests that sit beside a changed file on disk', () => {
    const plan = planForFiles({ changed: ['scripts/githooks/changes.mjs'], deleted: [] });
    expect(testRunOf(plan)).toContain('scripts/githooks/changes.test.mjs');
  });

  it.each([
    ['a validator module', 'packages/textscene-core/src/resources/sky/linterValidators.ts', IMPORT_SWEEP],
    ['a validator module', 'packages/textscene-core/src/resources/sky/linterValidators.ts', REGISTRY_SWEEP],
    ['a Control slice', 'packages/textscene-core/src/nodes/2d/ui/label/Component.tsx', THEME_SWEEP],
    ['an app source file', 'apps/textscene-web/src/App.tsx', REPOSITORY_SWEEP],
    ['a script', 'scripts/visual/scenes.mjs', REPOSITORY_SWEEP],
    ['a script', 'scripts/visual/scenes.mjs', 'scripts/showcase/browser.test.mjs'],
    ['a core source file', 'packages/textscene-core/src/index.ts', 'scripts/resourceLookups.test.mjs'],
    [
      'a test file',
      'packages/textscene-core/src/packageExports.test.ts',
      'scripts/coreSourceImports.test.mjs',
    ],
  ])('runs each test that reads the whole tree of %s, %s', (_what, path, sweep) => {
    expect(testRunOf(planForFiles({ changed: [path], deleted: [] }))).toContain(sweep);
  });

  it('leaves a sweep of core alone for a change to an app or a document (edge case)', () => {
    const files = {
      changed: ['apps/textscene-web/src/App.tsx', 'packages/textscene-core/README.md'],
      deleted: [],
    };
    expect(testRunOf(planForFiles(files))).not.toContain(REGISTRY_SWEEP);
  });

  it('runs the static checks over the whole repository when the base is unknown', () => {
    expect(planForFiles(undefined)).toEqual(STATIC_GATE);
  });

  it('runs nothing for files no check reads', () => {
    expect(planForFiles({ changed: [], deleted: ['.claude/skills/gone.sh'] })).toEqual([]);
  });
});

describe('git', () => {
  it('keeps the space before the first word, which is part of a file', () => {
    expect(git('log', '-1', '--format=%n  a%n')).toBe('\n  a');
  });

  it('gives an empty string for a command that prints nothing (edge case)', () => {
    expect(git('diff', 'HEAD', 'HEAD')).toBe('');
  });

  it('prints a path as it is, whatever its characters', () => {
    expect(git('config', '--get', 'core.quotePath')).toBe('false');
  });

  it('throws on a failed command', () => {
    expect(() => git('rev-parse', '--verify', 'no-such-revision')).toThrow('no-such-revision');
  });
});

describe('readAt', () => {
  it('reads a file at a revision', () => {
    const run = (...args) => `text of ${args.join(' ')}`;
    expect(readAt('abc', 'src/a.ts', run)).toBe('text of cat-file blob abc:src/a.ts');
  });

  it('gives nothing for a folder, which has no text (edge case)', () => {
    expect(readAt('HEAD', 'scripts')).toBeUndefined();
  });

  it('gives nothing for a file the revision does not hold', () => {
    const run = () => {
      throw new Error('fatal: path does not exist');
    };
    expect(readAt('abc', 'src/new.ts', run)).toBeUndefined();
  });
});

describe('the history of a commit', () => {
  function twoCommits() {
    const { git, commit } = gitRepository();
    return { git, older: commit('a.ts'), newer: commit('b.ts') };
  }

  it('tells a commit that another one builds on, or is, from a later one', () => {
    const { git, older, newer } = twoCommits();
    expect(isAncestor(older, newer, git)).toBe(true);
    expect(isAncestor(newer, newer, git)).toBe(true);
    expect(isAncestor(newer, older, git)).toBe(false);
  });

  it('knows a commit of the clone by its short hash, and neither builds on nor holds an unknown one', () => {
    const { git, newer } = twoCommits();
    expect(holdsCommit(newer.slice(0, 8), git)).toBe(true);
    expect(holdsCommit('0'.repeat(40), git)).toBe(false);
    expect(isAncestor('0'.repeat(40), newer, git)).toBe(false);
  });
});

describe('treeHolds', () => {
  const COMMITS = { 'HEAD^{commit}': 'abc', 'main^{commit}': 'abc', 'other^{commit}': 'def' };
  const STATUS = ['status', '--porcelain', '-z', '--untracked-files=normal'];
  const git =
    (status) =>
    (...args) => {
      if (args[0] === 'rev-parse') {
        const commit = COMMITS[args.at(-1)];
        if (!commit) throw new Error(`fatal: bad revision ${args.at(-1)}`);
        return commit;
      }
      expect(args).toEqual(STATUS);
      return status;
    };

  it('holds a checked-out revision in a clean tree', () => {
    expect(treeHolds('main', git(''))).toBe(true);
  });

  it('leaves out a revision of another commit', () => {
    expect(treeHolds('other', git(''))).toBe(false);
  });

  it('leaves out a checked-out revision in a tree with an edit or an untracked file', () => {
    expect(treeHolds('main', git(' M src/a.ts\0?? src/new.ts\0'))).toBe(false);
  });

  it('leaves out a revision this clone cannot name', () => {
    expect(treeHolds('gone', git(''))).toBe(false);
  });
});
