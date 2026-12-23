import { describe, expect, it } from 'vitest';
import { casesNamed, testReference, testResults, vitestRuns } from './namedTests.mjs';

describe('testReference', () => {
  it.each([
    ['`a/b.test.ts > keeps the outer draw`', { path: 'a/b.test.ts', name: 'keeps the outer draw' }],
    ['`a/b.test.ts > keeps `group` 0`', { path: 'a/b.test.ts', name: 'keeps `group` 0' }],
    ['a/b.test.mjs > hooks > in a > b', { path: 'a/b.test.mjs', name: 'hooks > in a > b' }],
    ['`a/[id]/b@2.test.ts > keeps it`', { path: 'a/[id]/b@2.test.ts', name: 'keeps it' }],
  ])('reads %s', (cell, reference) => {
    expect(testReference(cell)).toEqual(reference);
  });

  it.each([
    ['a file with no title', '`a/b.test.ts`'],
    ['a production file', '`a/b.ts > keeps it`'],
    ['a sentence', 'the test in a/b.test.ts > keeps it'],
    ['a file outside the repository', '`/tmp/a.test.ts > keeps it`'],
    ['an option of a command', '`--config=a.test.ts > keeps it`'],
    ['a path that vitest reports in another form', '`./a/b.test.ts > keeps it`'],
    ['a path that leaves the repository', '`../a/b.test.ts > keeps it`'],
  ])('refuses %s', (_, cell) => {
    expect(testReference(cell)).toBeNull();
  });
});

describe('vitestRuns', () => {
  const reference = (path, name) => ({ path, name });
  const ENGINE = reference('scripts/godot-ref/run.engine.test.mjs', 'sky');

  it('runs the tests that need Godot with their own configuration', () => {
    const [plain, engine] = vitestRuns([reference('a.test.ts', 'a'), ENGINE]);
    expect(plain).toEqual({ options: ['--testNamePattern', expect.any(String)], paths: ['a.test.ts'] });
    expect(engine.options.slice(-2)).toEqual(['--config', 'scripts/godot-ref/vitest.config.ts']);
    expect(engine.paths).toEqual([ENGINE.path]);
  });

  it('starts no run with no file, which would run every test', () => {
    expect(vitestRuns([ENGINE])).toHaveLength(1);
    expect(vitestRuns([reference('a.test.ts', 'a')])).toHaveLength(1);
  });

  it('runs a file once, and only the cases that the names match', () => {
    const [{ options, paths }] = vitestRuns([
      reference('a.test.ts', 'hooks > keeps (a)'),
      reference('a.test.ts', 'hooks > keeps b'),
    ]);
    const pattern = new RegExp(options[1]);
    const isRun = (fullName) => pattern.test(fullName);
    expect(['hooks > keeps (a)', 'hooks > keeps b', 'hooks > keeps a'].map(isRun)).toEqual([
      true,
      true,
      false,
    ]);
    expect(paths).toEqual(['a.test.ts']);
  });

  it('runs each case of a named suite, and none of a suite whose name only holds the same words', () => {
    const [{ options }] = vitestRuns([reference('a.test.ts', 'hooks')]);
    const names = ['hooks > keeps a', 'hooks of a frame > keeps a', 'draw hooks > keeps a'];
    expect(names.filter((fullName) => new RegExp(options[1]).test(fullName))).toEqual(['hooks > keeps a']);
  });

  it('starts none for no file at all (edge case)', () => {
    expect(vitestRuns([])).toEqual([]);
  });
});

describe('casesNamed', () => {
  const cases = ['hooks > keeps a', 'hooks > keeps b', 'hooks of a frame > keeps a'];

  it('gives each case of a suite, and none of a suite whose name only starts the same', () => {
    expect(casesNamed('hooks', cases)).toEqual(['hooks > keeps a', 'hooks > keeps b']);
  });

  it('gives the one case a whole name names', () => {
    expect(casesNamed('hooks > keeps b', cases)).toEqual(['hooks > keeps b']);
  });

  it('gives none for a name that no case holds, and none of no cases (edge case)', () => {
    expect(casesNamed('keeps a', cases)).toEqual([]);
    expect(casesNamed('hooks', [])).toEqual([]);
  });
});

describe('testResults', () => {
  const assertion = (ancestorTitles, title, status) => ({ ancestorTitles, title, status });
  const resultsOf = (...files) =>
    testResults({
      json: JSON.stringify({ testResults: files }),
      words: 'the words of vitest',
      root: '/repo',
      references: [
        { path: 'a/b.test.ts', name: 'hooks' },
        { path: 'a/b.test.ts', name: 'runs alone' },
      ],
    });
  const FILE = {
    name: '/repo/a/b.test.ts',
    status: 'passed',
    message: '',
    assertionResults: [
      assertion(['hooks', 'in a frame'], 'keeps a', 'passed'),
      assertion(['hooks'], 'keeps c', 'skipped'),
      assertion([], 'runs alone', 'passed'),
    ],
  };

  it('gives the full name of each passed case, by the path of its file in the repository', () => {
    expect(resultsOf(FILE)).toEqual({
      passedCases: new Map([['a/b.test.ts', ['hooks > in a frame > keeps a', 'runs alone']]]),
      testFaults: [],
      hasFailedFile: false,
    });
  });

  it('names each failed case of a file, beside those that pass', () => {
    const failed = ['keeps d', 'keeps e'].map((title) => assertion(['hooks'], title, 'failed'));
    const file = { ...FILE, status: 'failed', assertionResults: [...FILE.assertionResults, ...failed] };
    const { passedCases, testFaults } = resultsOf(file);
    expect(testFaults).toEqual(['a/b.test.ts failed: hooks > keeps d, hooks > keeps e']);
    expect(passedCases.get('a/b.test.ts')).toHaveLength(2);
  });

  it('gives no fault for a failed case that no name asks for, and says that a file failed', () => {
    const file = { ...FILE, status: 'failed', assertionResults: [assertion([], 'draws', 'failed')] };
    expect(resultsOf(file)).toMatchObject({ testFaults: [], hasFailedFile: true });
  });

  it('gives the message of a file that fails with no failed case', () => {
    const file = { ...FILE, status: 'failed', message: 'Cannot find module', assertionResults: [] };
    expect(resultsOf(file)).toEqual({
      passedCases: new Map([['a/b.test.ts', []]]),
      testFaults: ['a/b.test.ts failed: Cannot find module'],
      hasFailedFile: true,
    });
  });

  it('gives the words of vitest for a file that fails with no failed case and no message', () => {
    const file = { ...FILE, status: 'failed', assertionResults: [] };
    expect(resultsOf(file).testFaults).toEqual(['a/b.test.ts failed: the words of vitest']);
  });

  it('gives a file that ran no case an empty list (edge case)', () => {
    expect(resultsOf({ ...FILE, assertionResults: [] }).passedCases.get('a/b.test.ts')).toEqual([]);
  });

  it('throws on a report that does not read', () => {
    expect(() => testResults({ json: '', words: '', root: '/repo', references: [] })).toThrow(SyntaxError);
  });
});
