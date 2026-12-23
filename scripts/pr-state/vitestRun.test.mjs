import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, onTestFinished } from 'vitest';
import { runNamedTests } from './vitestRun.mjs';

const SUITE = `
describe('the merge rule', () => {
  describe('of a surface', () => {
    it('splits on a > b', () => {});
    it('splits on the LOD', () => {});
    it('merges two equal draws', () => { throw new Error('not yet'); });
  });
  it('keeps the order', () => {});
});
`;

/** A folder that holds `files`, each by its name. The test's end removes it. */
function folderWith(files) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'named-tests-')));
  onTestFinished(() => rmSync(root, { recursive: true }));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(root, name), text);
  return root;
}

const configWith = (fields) => `export default { test: { globals: true, ${fields} } };\n`;
const PLAIN_CONFIG = configWith('');

const THE_MERGE_RULE = { path: 'run.test.mjs', name: 'the merge rule' };
const named = (name) => ({ path: 'run.test.mjs', name: `the merge rule > ${name}` });

/** Each case starts a vitest of its own, which has to compete with the workers of this one. */
const NESTED_RUN_MS = 60_000;

describe('runNamedTests', { timeout: NESTED_RUN_MS }, () => {
  it('runs the cases that the names name through every level of a suite, and gives those that pass', () => {
    const root = folderWith({ 'run.test.mjs': SUITE, 'vitest.config.mjs': PLAIN_CONFIG });
    expect(runNamedTests([named('of a surface > splits on a > b'), named('keeps the order')], root)).toEqual({
      passedCases: new Map([
        [
          'run.test.mjs',
          ['the merge rule > of a surface > splits on a > b', 'the merge rule > keeps the order'],
        ],
      ]),
      testFaults: [],
    });
  });

  it('gives a suite with a failed case as a fault, beside the cases that pass', () => {
    const root = folderWith({ 'run.test.mjs': SUITE, 'vitest.config.mjs': PLAIN_CONFIG });
    const { passedCases, testFaults } = runNamedTests([THE_MERGE_RULE], root);
    expect(passedCases.get('run.test.mjs')).toHaveLength(3);
    expect(testFaults).toEqual([
      'run.test.mjs failed: the merge rule > of a surface > merges two equal draws',
    ]);
  });

  it('names the signal that stopped vitest, as one for a full memory leaves no words', () => {
    const config = 'process.kill(process.pid, "SIGKILL");\nexport default {};\n';
    const root = folderWith({ 'run.test.mjs': SUITE, 'vitest.config.mjs': config });
    expect(runNamedTests([THE_MERGE_RULE], root).testFaults).toEqual([
      'vitest failed on run.test.mjs: stopped by SIGKILL',
    ]);
  });

  it('gives the words of vitest for a file whose worker stops, as its result holds no reason', () => {
    const root = folderWith({
      'run.test.mjs': `it('draws', () => { process.kill(process.pid, 'SIGKILL'); });\n`,
      'vitest.config.mjs': configWith(`pool: 'forks'`),
    });
    expect(runNamedTests([{ path: 'run.test.mjs', name: 'draws' }], root).testFaults).toEqual([
      expect.stringMatching(/^run\.test\.mjs failed: [^]*Worker/),
    ]);
  });

  it('gives a file that fails after its last case as a fault', () => {
    const suite = `afterAll(() => { throw new Error('a scene is kept'); });\nit('draws', () => {});\n`;
    const root = folderWith({ 'run.test.mjs': suite, 'vitest.config.mjs': PLAIN_CONFIG });
    expect(runNamedTests([{ path: 'run.test.mjs', name: 'draws' }], root).testFaults).toEqual([
      expect.stringMatching(/^run\.test\.mjs failed: [^]*a scene is kept/),
    ]);
  });

  it('gives an error that no test caught as a fault, as vitest fails on it', () => {
    const suite = `it('draws', () => { setTimeout(() => { throw new Error('too late'); }); });\n`;
    const root = folderWith({ 'run.test.mjs': suite, 'vitest.config.mjs': PLAIN_CONFIG });
    expect(runNamedTests([{ path: 'run.test.mjs', name: 'draws' }], root).testFaults).toEqual([
      expect.stringMatching(/^vitest failed on run\.test\.mjs: [^]*too late/),
    ]);
  });

  it('gives the words of vitest when a setup fails before a test runs', () => {
    const root = folderWith({
      'run.test.mjs': SUITE,
      'setup.mjs': `export default () => { throw new Error('expected Godot on the path'); };`,
      'vitest.config.mjs': configWith(`globalSetup: './setup.mjs'`),
    });
    expect(runNamedTests([THE_MERGE_RULE], root)).toEqual({
      passedCases: new Map([['run.test.mjs', []]]),
      testFaults: [expect.stringMatching(/^vitest failed on run\.test\.mjs: [^]*expected Godot on the path/)],
    });
  });

  it('runs no case of a named file that only another file names', () => {
    const root = folderWith({
      'parse.test.mjs': `it('reads', () => {});\n`,
      'print.test.mjs': `it('reads', () => { throw new Error('not named'); });\nit('writes', () => {});\n`,
      'vitest.config.mjs': PLAIN_CONFIG,
    });
    const references = [
      { path: 'parse.test.mjs', name: 'reads' },
      { path: 'print.test.mjs', name: 'writes' },
    ];
    expect(runNamedTests(references, root)).toEqual({
      passedCases: new Map([
        ['parse.test.mjs', ['reads']],
        ['print.test.mjs', ['writes']],
      ]),
      testFaults: [],
    });
  });

  it('keeps the passed cases of a file whose path holds the path of another one', () => {
    const root = folderWith({
      'draw.test.mjs': `it('draws', () => {});\n`,
      'withdraw.test.mjs': `it('withdraws', () => {});\n`,
      'vitest.config.mjs': PLAIN_CONFIG,
    });
    const references = [
      { path: 'withdraw.test.mjs', name: 'withdraws' },
      { path: 'draw.test.mjs', name: 'draws' },
    ];
    expect(runNamedTests(references, root).passedCases).toEqual(
      new Map([
        ['withdraw.test.mjs', ['withdraws']],
        ['draw.test.mjs', ['draws']],
      ])
    );
  });

  it('reads no failed run as a pass, and names the file that broke it', () => {
    const root = folderWith({
      'draw.test.mjs': `it('draws', () => {});\n`,
      'withdraw.test.mjs': `import './gone.mjs';\n`,
      'vitest.config.mjs': PLAIN_CONFIG,
    });
    expect(runNamedTests([{ path: 'draw.test.mjs', name: 'draws' }], root)).toEqual({
      passedCases: new Map([['draw.test.mjs', ['draws']]]),
      testFaults: [expect.stringMatching(/^vitest failed on draw\.test\.mjs: [^]*FAIL +withdraw\.test\.mjs/)],
    });
  });

  it('gives a file that does not load as a fault, beside the cases of the others', () => {
    const root = folderWith({
      'gone.test.mjs': `import './gone.mjs';\n${SUITE}`,
      'run.test.mjs': SUITE,
      'vitest.config.mjs': PLAIN_CONFIG,
    });
    const both = [{ ...named('keeps the order'), path: 'gone.test.mjs' }, named('keeps the order')];
    expect(runNamedTests(both, root)).toEqual({
      passedCases: new Map([
        ['gone.test.mjs', []],
        ['run.test.mjs', ['the merge rule > keeps the order']],
      ]),
      testFaults: [expect.stringMatching(/^gone\.test\.mjs failed: [^]*Cannot find module '\.\/gone\.mjs'/)],
    });
  });

  it('starts no run for a file that is not there (edge case)', () => {
    expect(runNamedTests([{ path: 'gone.test.mjs', name: 'a' }], folderWith({}))).toEqual({
      passedCases: new Map(),
      testFaults: [],
    });
  });
});
