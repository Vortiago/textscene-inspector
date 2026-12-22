import { describe, expect, it } from 'vitest';
import { casesNamed, passedCases, testReference, vitestRuns } from './namedTests.mjs';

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
  ])('refuses %s', (_, cell) => {
    expect(testReference(cell)).toBeNull();
  });
});

describe('vitestRuns', () => {
  const reference = (path, name) => ({ path, name });
  const ENGINE = reference('scripts/godot-ref/run.engine.test.mjs', 'sky');

  it('runs the tests that need Godot with their own configuration', () => {
    const [plain, engine] = vitestRuns([reference('a.test.ts', 'a'), ENGINE]);
    expect(plain).toEqual({ options: ['--testNamePattern', RegExp.escape('a')], paths: ['a.test.ts'] });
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
});

describe('passedCases', () => {
  const assertion = (ancestorTitles, title, status) => ({ ancestorTitles, title, status });
  const run = JSON.stringify({
    testResults: [
      {
        name: '/repo/a/b.test.ts',
        assertionResults: [
          assertion(['hooks', 'in a frame'], 'keeps a', 'passed'),
          assertion(['hooks'], 'keeps b', 'failed'),
          assertion(['hooks'], 'keeps c', 'skipped'),
          assertion([], 'runs alone', 'passed'),
        ],
      },
      { name: '/repo/a/c.test.ts', assertionResults: [] },
    ],
  });

  it('gives the full name of each passed case, by the path of its file in the repository', () => {
    const cases = passedCases(run, '/repo');
    expect(cases.get('a/b.test.ts')).toEqual(['hooks > in a frame > keeps a', 'runs alone']);
  });

  it('gives a file that ran no case an empty list (edge case)', () => {
    expect(passedCases(run, '/repo').get('a/c.test.ts')).toEqual([]);
  });

  it('leaves out a file that did not load', () => {
    const file = { name: '/repo/a.test.ts', assertionResults: [], message: 'Cannot find module' };
    expect(passedCases(JSON.stringify({ testResults: [file] }), '/repo')).toEqual(new Map());
  });

  it('throws on a run that wrote no result', () => {
    expect(() => passedCases('', '/repo')).toThrow('expected the JSON report of a vitest run');
  });
});
