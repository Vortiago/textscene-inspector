import { describe, expect, it } from 'vitest';
import { casesNamed, resultOfFile, testReference, vitestRuns } from './namedTests.mjs';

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
    expect(plain).toEqual({ path: 'a.test.ts', options: ['--testNamePattern', expect.any(String)] });
    expect(engine.path).toBe(ENGINE.path);
    expect(engine.options.slice(-2)).toEqual(['--config', 'scripts/godot-ref/vitest.config.ts']);
  });

  it('runs a file once, and only the cases that the names match', () => {
    const runs = vitestRuns([
      reference('a.test.ts', 'hooks > keeps (a)'),
      reference('b.test.ts', 'hooks > keeps a'),
      reference('a.test.ts', 'hooks > keeps b'),
    ]);
    expect(runs.map(({ path }) => path)).toEqual(['a.test.ts', 'b.test.ts']);
    const pattern = new RegExp(runs[0].options[1]);
    const names = ['hooks > keeps (a)', 'hooks > keeps b', 'hooks > keeps a'];
    expect(names.filter((fullName) => pattern.test(fullName))).toEqual([
      'hooks > keeps (a)',
      'hooks > keeps b',
    ]);
  });

  it('runs each case of a named suite, and none of a suite whose name only holds the same words', () => {
    const [{ options }] = vitestRuns([reference('a.test.ts', 'hooks')]);
    const names = ['hooks > keeps a', 'hooks of a frame > keeps a', 'draw hooks > keeps a'];
    expect(names.filter((fullName) => new RegExp(options[1]).test(fullName))).toEqual(['hooks > keeps a']);
  });

  it('starts none for no file, which would run every test (edge case)', () => {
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

describe('resultOfFile', () => {
  const assertion = (ancestorTitles, title, status) => ({ ancestorTitles, title, status });
  const resultIn = (...files) =>
    resultOfFile({
      json: JSON.stringify({ testResults: files }),
      words: 'the words of vitest',
      path: 'a/b.test.ts',
      root: '/repo',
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

  it('gives the full name of each passed case', () => {
    expect(resultIn(FILE)).toEqual({
      passedCases: ['hooks > in a frame > keeps a', 'runs alone'],
      fault: null,
    });
  });

  it('reads no other file of the run', () => {
    const other = { ...FILE, name: '/repo/a/a/b.test.ts', status: 'failed', assertionResults: [] };
    expect(resultIn(other, FILE)).toEqual(resultIn(FILE));
  });

  it('names each failed case, beside those that pass', () => {
    const failed = ['keeps d', 'keeps e'].map((title) => assertion(['hooks'], title, 'failed'));
    const file = { ...FILE, status: 'failed', assertionResults: [...FILE.assertionResults, ...failed] };
    const { passedCases, fault } = resultIn(file);
    expect(fault).toBe('a/b.test.ts failed: hooks > keeps d, hooks > keeps e');
    expect(passedCases).toHaveLength(2);
  });

  it('gives the message of a file that fails with no failed case', () => {
    const file = { ...FILE, status: 'failed', message: 'Cannot find module', assertionResults: [] };
    expect(resultIn(file)).toEqual({
      passedCases: [],
      fault: 'a/b.test.ts failed: Cannot find module',
    });
  });

  it('gives the words of vitest for a file that fails with no failed case and no message', () => {
    const file = { ...FILE, status: 'failed', assertionResults: [] };
    expect(resultIn(file).fault).toBe('a/b.test.ts failed: the words of vitest');
  });

  it('gives no case and no fault for a file that the run lacks (edge case)', () => {
    expect(resultIn()).toEqual({ passedCases: [], fault: null });
  });

  it('throws on a report that does not read', () => {
    expect(() => resultOfFile({ json: '', words: '', path: 'a.test.ts', root: '/repo' })).toThrow(
      SyntaxError
    );
  });
});
