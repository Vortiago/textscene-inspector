import { describe, expect, it } from 'vitest';
import { stateTables } from './stateTables.mjs';
import { gitFacts, namedTestFiles } from './tableFacts.mjs';

describe('namedTestFiles', () => {
  it('gives the test files of the three tables, once each', () => {
    const tables = stateTables(
      [
        '## Family',
        '| Case | Source | Covered by |',
        '| a | a.cpp:1 | `a.test.ts > a` |',
        '| b | a.cpp:2 | does not apply: b |',
        '## Review findings',
        '| Comment | Finding | Kind | Outcome | Proof |',
        '| 1 | a | b | declined | `b.test.ts > b` |',
        '| 2 | a | b | fixed | 46cbf032 |',
        '## Checks',
        '| Kind | Check |',
        '| b | `a.test.ts > b` |',
      ].join('\n')
    );
    expect(namedTestFiles(tables)).toEqual(['a.test.ts', 'b.test.ts']);
  });
});

describe('gitFacts', () => {
  /** A git that answers these commands and fails on every other one, as git does for a missing file. */
  function factsWith(answers) {
    return gitFacts({ base: 'b1', head: 'h1' }, (...args) => {
      const answer = answers[args.join(' ')];
      if (answer === undefined) throw new Error(`git ${args.join(' ')}`);
      return answer;
    });
  }

  it('tells a file the change touches from one it leaves alone, from the base or a later commit', () => {
    const facts = factsWith({
      'diff --name-only b1 h1 -- a.ts': 'a.ts',
      'diff --name-only c1 h1 -- a.ts': '',
    });
    expect(facts.isChangedByPullRequest('a.ts')).toBe(true);
    expect(facts.isChangedSince('c1', 'a.ts')).toBe(false);
  });

  it('finds a commit by its short hash among those the change adds after the finding', () => {
    const facts = factsWith({ 'rev-list h1 ^b1 ^c1': '46cbf0321\n89a96e021' });
    expect(facts.isLaterCommit('c1', '89a96e02')).toBe(true);
    expect(facts.isLaterCommit('c1', 'c1c1c1c1')).toBe(false);
  });

  it('takes no word for a commit (error path)', () => {
    expect(factsWith({}).isLaterCommit('c1', '--all')).toBe(false);
  });

  it('finds a line of a file at the base, and none past its end or in a file the base lacks', () => {
    const facts = factsWith({ 'show b1:a.ts': 'one\ntwo' });
    expect([0, 2, 3].map((line) => facts.isLineOnBase('a.ts', line))).toEqual([false, true, false]);
    expect(facts.isLineOnBase('new.ts', 1)).toBe(false);
  });
});
