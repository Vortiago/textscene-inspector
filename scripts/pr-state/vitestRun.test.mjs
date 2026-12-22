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

describe('runNamedTests', () => {
  it('runs the cases that the names name through every level of a suite, and gives those that pass', () => {
    const root = folderWith({ 'run.test.mjs': SUITE, 'vitest.config.mjs': configWith('') });
    const references = ['splits on a > b', 'merges two equal draws'].map((title) => ({
      path: 'run.test.mjs',
      name: `the merge rule > of a surface > ${title}`,
    }));
    expect(runNamedTests(references, root)).toEqual(
      new Map([['run.test.mjs', ['the merge rule > of a surface > splits on a > b']]])
    );
  });

  it('throws with the words of vitest when a setup fails before a test runs (error path)', () => {
    const root = folderWith({
      'run.test.mjs': SUITE,
      'setup.mjs': `export default () => { throw new Error('expected Godot on the path'); };`,
      'vitest.config.mjs': configWith(`globalSetup: './setup.mjs'`),
    });
    expect(() => runNamedTests([{ path: 'run.test.mjs', name: 'the merge rule' }], root)).toThrow(
      /^vitest did not run run\.test\.mjs: [^]*expected Godot on the path/
    );
  });

  it('throws with the words of vitest when a file does not load (error path)', () => {
    const files = { 'run.test.mjs': `import './gone.mjs';\n${SUITE}`, 'vitest.config.mjs': configWith('') };
    expect(() =>
      runNamedTests([{ path: 'run.test.mjs', name: 'the merge rule' }], folderWith(files))
    ).toThrow(/^vitest did not run run\.test\.mjs: [^]*Cannot find module '\.\/gone\.mjs'/);
  });

  it('starts no run for a file that is not there (edge case)', () => {
    expect(runNamedTests([{ path: 'gone.test.mjs', name: 'a' }], folderWith({}))).toEqual(new Map());
  });
});
