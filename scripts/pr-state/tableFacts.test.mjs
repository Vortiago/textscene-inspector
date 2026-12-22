import { describe, expect, it } from 'vitest';
import { gitRepository } from '../githooks/gitRepository.testkit.mjs';
import { stateTables } from './stateTables.mjs';
import { stateText } from './stateText.testkit.mjs';
import { gitFacts, testsNamedIn } from './tableFacts.mjs';

describe('testsNamedIn', () => {
  it('gives the tests of the three tables, and none for a cell that names no test', () => {
    const tables = stateTables(
      stateText({
        family: ['| a | a.cpp:1 | `a.test.ts > a` |', '| b | a.cpp:2 | does not apply: b |'],
        findings: ['| 1 | a | b | declined | `b.test.ts > b` |', '| 2 | a | b | fixed | 46cbf032 |'],
        checks: ['| b | `a.test.ts > b` |'],
      })
    );
    expect(testsNamedIn(tables)).toEqual([
      { path: 'a.test.ts', name: 'a' },
      { path: 'b.test.ts', name: 'b' },
      { path: 'a.test.ts', name: 'b' },
    ]);
  });

  it('gives none for three empty tables (edge case)', () => {
    expect(testsNamedIn(stateTables(stateText({})))).toEqual([]);
  });

  it('gives the tests of the tables that read, when one does not', () => {
    const text = stateText({ checks: ['| b | `a.test.ts > b` |'] }).replace('## Family', '## Cases');
    expect(testsNamedIn(stateTables(text))).toEqual([{ path: 'a.test.ts', name: 'b' }]);
  });
});

describe('gitFacts', () => {
  /** A pull request of two commits on a main that holds `old.ts`: a reviewer read the first commit. */
  function pullRequest() {
    const { git, commit } = gitRepository();
    const base = commit('old.ts', '\n\none\ntwo\n');
    git('update-ref', 'refs/remotes/origin/main', base);
    git('checkout', '-q', '-b', 'topic');
    const reviewed = commit('a.test.ts');
    const fix = commit('b.ts');
    const factsNow = () =>
      gitFacts({ base: git('merge-base', 'HEAD', 'origin/main'), head: git('rev-parse', 'HEAD') }, git);
    return { git, commit, base, reviewed, fix, factsNow };
  }

  /** Main moves on by one commit to `file`, and the branch merges it. */
  function mergeMainWith(file, { git, commit }) {
    git('checkout', '-q', 'main');
    git('update-ref', 'refs/remotes/origin/main', commit(file, 'export const isFromMain = true;\n'));
    git('checkout', '-q', 'topic');
    git('merge', '-q', '--no-edit', 'main');
  }

  it('tells a file the change touches from one it leaves alone', () => {
    const facts = pullRequest().factsNow();
    expect(['a.test.ts', 'b.ts', 'old.ts'].map(facts.isChangedByPullRequest)).toEqual([true, true, false]);
  });

  it('tells a file changed since the finding from one changed before it', () => {
    const { reviewed, factsNow } = pullRequest();
    const { isChangedSince } = factsNow();
    expect(['a.test.ts', 'b.ts'].map((path) => isChangedSince(reviewed, path))).toEqual([false, true]);
  });

  describe('isOnChangedLine', () => {
    /** A change that deletes line 2 of four, adds one at the end, and then goes on past a merge of main. */
    function changeWithAGap() {
      const change = pullRequest();
      const { git, commit } = change;
      git('checkout', '-q', '-B', 'topic', 'main');
      const lines = (...kept) => kept.map((line) => `${line}\n`).join('');
      git('update-ref', 'refs/remotes/origin/main', commit('gap.ts', lines('draw', 'guard', 'a', 'b', 'c')));
      const reviewed = commit('gap.ts', lines('draw', 'a', 'b', 'c', 'd'));
      git('checkout', '-q', '-B', 'main', 'origin/main');
      git('checkout', '-q', 'topic');
      mergeMainWith('late.ts', change);
      const on = (first, last) => ({ commit: reviewed, lines: { path: 'gap.ts', first, last } });
      return { isOnChangedLine: change.factsNow().isOnChangedLine, on };
    }

    it('counts the line above a removed one and the line below it, whatever the comment shows', () => {
      const { isOnChangedLine, on } = changeWithAGap();
      expect([1, 2, 3, 4, 5].map((line) => isOnChangedLine(on(line, line)))).toEqual([
        true,
        true,
        false,
        false,
        true,
      ]);
    });

    it('counts a range that holds a changed line, and none that the change left alone', () => {
      const { isOnChangedLine, on } = changeWithAGap();
      expect([isOnChangedLine(on(3, 4)), isOnChangedLine(on(3, 5))]).toEqual([false, true]);
    });

    it('counts no line of a parent pull request that main took as one squashed commit', () => {
      const { git, commit, factsNow } = pullRequest();
      const parent = commit('parent.ts', 'draw\nguard\n');
      const reviewed = commit('child.ts', 'mesh\n');
      git('checkout', '-q', 'main');
      git('merge', '-q', '--squash', parent);
      git('commit', '-q', '-m', 'the parent');
      git('update-ref', 'refs/remotes/origin/main', 'main');
      git('checkout', '-q', 'topic');
      git('merge', '-q', '--no-edit', 'main');
      const isChanged = (path) =>
        factsNow().isOnChangedLine({ commit: reviewed, lines: { path, first: 1, last: 1 } });
      expect(['parent.ts', 'child.ts'].map(isChanged)).toEqual([false, true]);
    });

    it('counts a comment with no lines, and one on a commit this clone lacks (edge case)', () => {
      const { isOnChangedLine, on } = changeWithAGap();
      expect(isOnChangedLine({ ...on(3, 3), lines: null })).toBe(true);
      expect(isOnChangedLine({ ...on(3, 3), commit: '0'.repeat(40) })).toBe(true);
    });
  });

  it('counts no edit that a merge of main brings', () => {
    const change = pullRequest();
    mergeMainWith('old.ts', change);
    expect(change.factsNow().isChangedSince(change.reviewed, 'old.ts')).toBe(false);
  });

  it('counts no edit of a merge of main in a file that both sides changed', () => {
    const { git, commit, factsNow } = pullRequest();
    const lines = (first, last) => `${first}\n${'the same\n'.repeat(9)}${last}\n`;
    git('checkout', '-q', 'main');
    git('update-ref', 'refs/remotes/origin/main', commit('both.ts', lines('one', 'two')));
    git('checkout', '-q', '-B', 'topic', 'main');
    const reviewed = commit('both.ts', lines('one', 'the branch'));
    git('checkout', '-q', 'main');
    git('update-ref', 'refs/remotes/origin/main', commit('both.ts', lines('main', 'two')));
    git('checkout', '-q', 'topic');
    git('merge', '-q', '--no-edit', 'main');

    expect(factsNow().isChangedSince(reviewed, 'both.ts')).toBe(false);
  });

  it('counts no edit of the reviewed commit itself after a rebase', () => {
    const { git, commit, reviewed, factsNow } = pullRequest();
    git('checkout', '-q', '-B', 'topic', 'main');
    commit('c.ts');
    git('cherry-pick', reviewed);
    const { isChangedSince } = factsNow();
    expect(['a.test.ts', 'c.ts'].map((path) => isChangedSince(reviewed, path))).toEqual([false, true]);
  });

  it('counts no file that an amend of the reviewed commit leaves as it was', () => {
    const { git, commit, reviewed, factsNow } = pullRequest();
    git('checkout', '-q', '-B', 'topic', reviewed);
    commit('c.ts');
    git('reset', '-q', '--soft', 'HEAD~1');
    git('commit', '-q', '--amend', '--no-edit');
    const { isChangedSince } = factsNow();
    expect(['a.test.ts', 'c.ts'].map((path) => isChangedSince(reviewed, path))).toEqual([false, true]);
  });

  it('counts none when the reviewer read the head (edge case)', () => {
    const { fix, factsNow } = pullRequest();
    expect(factsNow().isChangedSince(fix, 'b.ts')).toBe(false);
  });

  it('counts a file that the merge itself edits (edge case)', () => {
    const change = pullRequest();
    mergeMainWith('old.ts', change);
    const { git, commit, reviewed, factsNow } = change;
    commit('a.test.ts', 'export const isResolved = true;\n');
    git('reset', '-q', '--soft', 'HEAD~1');
    git('commit', '-q', '--amend', '--no-edit');
    expect(factsNow().isChangedSince(reviewed, 'a.test.ts')).toBe(true);
  });

  it('finds a commit by its short hash among those the change adds after the finding', () => {
    const { reviewed, fix, factsNow } = pullRequest();
    const { isLaterCommit } = factsNow();
    expect(isLaterCommit(reviewed, fix.slice(0, 8))).toBe(true);
    expect(isLaterCommit(reviewed, reviewed)).toBe(false);
    expect(isLaterCommit(reviewed, '--all')).toBe(false);
  });

  it('counts each commit of the change as later than one that an amend took away', () => {
    const { base, reviewed, factsNow } = pullRequest();
    const { isLaterCommit } = factsNow();
    expect([reviewed, base].map((sha) => isLaterCommit('0292412a', sha))).toEqual([true, false]);
  });

  it('counts no commit that holds the reviewed change under a new hash', () => {
    const { git, commit, reviewed, factsNow } = pullRequest();
    git('checkout', '-q', '-B', 'topic', 'main');
    commit('c.ts');
    git('cherry-pick', reviewed);
    expect(factsNow().isLaterCommit(reviewed, git('rev-parse', 'HEAD'))).toBe(false);
    expect(factsNow().isLaterCommit(reviewed, git('rev-parse', 'HEAD~1'))).toBe(true);
  });

  it('counts neither the rebased copy nor its check as new when main changed a line beside the edit', () => {
    const { git, commit, factsNow } = pullRequest();
    const lines = (second, fourth) => ['one', second, 'three', fourth, 'five', ''].join('\n');
    git('checkout', '-q', 'main');
    commit('near.test.ts', lines('two', 'four'));
    git('checkout', '-q', '-B', 'topic');
    const reviewed = commit('near.test.ts', lines('edited', 'four'));
    git('checkout', '-q', 'main');
    git('update-ref', 'refs/remotes/origin/main', commit('near.test.ts', lines('two', 'moved')));
    git('checkout', '-q', '-B', 'topic', 'main');
    git('cherry-pick', reviewed);
    const { isLaterCommit, isChangedSince } = factsNow();
    expect(isLaterCommit(reviewed, git('rev-parse', 'HEAD'))).toBe(false);
    expect(isChangedSince(reviewed, 'near.test.ts')).toBe(false);
  });

  it('counts a check that only main edits after a rebase as not extended', () => {
    const { git, commit, factsNow } = pullRequest();
    const lines = (first, last) => `${first}\n${'the same\n'.repeat(9)}${last}\n`;
    git('checkout', '-q', 'main');
    commit('both.test.ts', lines('one', 'two'));
    git('checkout', '-q', '-B', 'topic');
    const reviewed = commit('both.test.ts', lines('one', 'the branch'));
    git('checkout', '-q', 'main');
    git('update-ref', 'refs/remotes/origin/main', commit('both.test.ts', lines('main', 'two')));
    git('checkout', '-q', '-B', 'topic', 'main');
    git('cherry-pick', reviewed);
    commit('c.ts');
    git('reset', '-q', '--soft', 'HEAD~1');
    git('commit', '-q', '--amend', '--no-edit');
    expect(factsNow().isChangedSince(reviewed, 'both.test.ts')).toBe(false);
  });

  it('counts no squash of the reviewed commits, and one that holds a fix too', () => {
    const { git, commit, base, fix: reviewed, factsNow } = pullRequest();
    git('checkout', '-q', '-B', 'topic', reviewed);
    git('reset', '-q', '--soft', base);
    git('commit', '-q', '-m', 'one commit');
    const squash = git('rev-parse', 'HEAD');
    expect(factsNow().isLaterCommit(reviewed, squash)).toBe(false);
    const fix = commit('b.ts', 'export const isFixed = true;\n');
    expect(factsNow().isLaterCommit(reviewed, fix)).toBe(true);
  });

  it('counts no squash of the last reviewed commits above one that stays', () => {
    const { git, commit, fix: kept, factsNow } = pullRequest();
    commit('b.ts', 'export const isDrawn = true;\n');
    const reviewed = commit('c.ts');
    git('checkout', '-q', '-B', 'topic', reviewed);
    git('reset', '-q', '--soft', kept);
    git('commit', '-q', '-m', 'one commit');
    expect(factsNow().isLaterCommit(reviewed, git('rev-parse', 'HEAD'))).toBe(false);
  });

  it('counts no rebased copy of a commit that changes no text', () => {
    const { git, commit, factsNow } = pullRequest();
    const reviewed = commit('box.png', '\0one');
    git('checkout', '-q', '-B', 'topic', 'main');
    git('cherry-pick', `${reviewed}~2..${reviewed}`);
    expect(factsNow().isLaterCommit(reviewed, git('rev-parse', 'HEAD'))).toBe(false);
  });

  it('counts an amend of the reviewed commit that holds a fix', () => {
    const { git, commit, reviewed, factsNow } = pullRequest();
    git('checkout', '-q', '-B', 'topic', reviewed);
    commit('a.test.ts', 'export const isFixed = true;\n');
    git('reset', '-q', '--soft', 'HEAD~1');
    git('commit', '-q', '--amend', '--no-edit');
    const { isLaterCommit, isChangedSince } = factsNow();
    expect(isLaterCommit(reviewed, git('rev-parse', 'HEAD'))).toBe(true);
    expect(isChangedSince(reviewed, 'a.test.ts')).toBe(true);
  });

  it('knows a commit of this clone by its short hash, and none it does not hold', () => {
    const { reviewed, factsNow } = pullRequest();
    expect(factsNow().isKnownCommit(reviewed.slice(0, 8))).toBe(true);
    expect(factsNow().isKnownCommit('0'.repeat(40))).toBe(false);
  });

  it('finds each line of a file on main, and none past its end or in a file main lacks', () => {
    const { isLineOnMain } = pullRequest().factsNow();
    expect([0, 4, 5].map((line) => isLineOnMain('old.ts', line))).toEqual([false, true, false]);
    expect(isLineOnMain('a.test.ts', 1)).toBe(false);
  });

  it('finds no line of an empty file on main (edge case)', () => {
    const { git, commit, factsNow } = pullRequest();
    git('checkout', '-q', 'main');
    git('update-ref', 'refs/remotes/origin/main', commit('empty.ts', ''));
    git('checkout', '-q', '-B', 'topic');
    expect(factsNow().isLineOnMain('empty.ts', 1)).toBe(false);
  });

  it('finds no line of a folder on main, whose listing is no code (edge case)', () => {
    const { git, factsNow } = pullRequest();
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    expect(factsNow().isLineOnMain('', 1)).toBe(false);
  });

  it('reads main, not the feature branch that a pull request goes into', () => {
    const { git, reviewed, fix } = pullRequest();
    const { isLineOnMain } = gitFacts({ base: reviewed, head: fix }, git);
    expect(isLineOnMain('a.test.ts', 1)).toBe(false);
  });

  it('asks git once for the findings of one commit', () => {
    const asked = [];
    const facts = gitFacts({ base: 'b1', head: 'h1' }, (...args) => {
      asked.push(args);
      return '46cbf0321';
    });
    facts.isLaterCommit('c1', '46cbf032');
    const askedForOne = asked.length;
    facts.isLaterCommit('c1', '89a96e02');
    expect(askedForOne).toBeGreaterThan(0);
    expect(asked).toHaveLength(askedForOne);
  });
});
