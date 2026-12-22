import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO_ROOT } from '../repoRoot.mjs';
import { isTestSuite, readImporters } from '../sourceTree.mjs';
import { readSourceSweeps, readsWholeTree, sourceSweeps } from './sourceSweeps.mjs';

const CORE_SWEEP = 'packages/core/src/a.test.ts';

/** The tests that a change to `path` picks among `rows`. */
const pickedBy = (rows, path) => rows.flatMap(({ reads, tests }) => (reads.test(path) ? tests : []));

describe('readsWholeTree', () => {
  it.each([
    'readdirSync(NODES_DIR)',
    "import.meta.glob('./*.ts')",
    "git('ls-files', 'packages')",
    'walk(srcRoot, isSource)',
    'nodeRegistry.getAllTypeNames()',
    'taggedIntSlots()',
  ])('takes a test that calls %s', (text) => {
    expect(readsWholeTree(text)).toBe(true);
  });

  it('leaves out a test that lists a folder it made itself (edge case)', () => {
    expect(readsWholeTree("const dir = mkdtempSync('x-'); readdirSync(dir);")).toBe(false);
  });

  it('leaves out a test that reads one file', () => {
    expect(readsWholeTree("readFileSync('a.ts')")).toBe(false);
  });

  const SUPPORT = readImporters(
    REPO_ROOT,
    ['packages/textscene-core/src', 'packages/textscene-dev-kit/src'].map((dir) => join(REPO_ROOT, dir))
  );
  const walkers = [...SUPPORT].filter(
    ([path, text]) =>
      /\/testing\/|^packages\/textscene-dev-kit\//.test(path) &&
      !isTestSuite(path) &&
      /\breaddirSync\(|'ls-files'/.test(text)
  );

  it.each(walkers)('knows an export of the test support module %s, which reads a folder', (_path, text) => {
    const exported = [...text.matchAll(/^export (?:const|function) (\w+)/gm)].map(([, name]) => `${name}(`);
    expect(exported.filter(readsWholeTree)).not.toEqual([]);
  });
});

describe('sourceSweeps', () => {
  it('picks a sweep for a change to the code of its own package, a test included', () => {
    const rows = sourceSweeps([[CORE_SWEEP, 'readdirSync(HERE)']]);
    expect(pickedBy(rows, 'packages/core/src/nodes/x.tsx')).toEqual([CORE_SWEEP]);
    expect(pickedBy(rows, 'packages/core/src/nodes/x.test.ts')).toEqual([CORE_SWEEP]);
    expect(rows.every(({ readsTests }) => readsTests)).toBe(true);
  });

  it('leaves a sweep alone for another package or a file that holds no code', () => {
    const rows = sourceSweeps([[CORE_SWEEP, 'readdirSync(HERE)']]);
    expect(pickedBy(rows, 'packages/core-extra/src/x.ts')).toEqual([]);
    expect(pickedBy(rows, 'packages/core/README.md')).toEqual([]);
  });

  it('picks a sweep that names the repository root for a change to any code', () => {
    const rows = sourceSweeps([[CORE_SWEEP, 'walkSources([repoRoot()])']]);
    expect(pickedBy(rows, 'scripts/x.mjs')).toEqual([CORE_SWEEP]);
    expect(pickedBy(rows, 'apps/web/src/x.tsx')).toEqual([CORE_SWEEP]);
    expect(pickedBy(rows, 'docs/x.mjs')).toEqual([]);
  });

  it('takes no source file that is no test', () => {
    expect(sourceSweeps([['packages/core/src/a.ts', 'readdirSync(HERE)']])).toEqual([]);
  });
});

describe('readSourceSweeps', () => {
  const named = 'packages/textscene-core/src/linter/nonFiniteInts.test.ts';
  const tests = (rows) => rows.flatMap((row) => row.tests);

  it('leaves out a test that a hand-written row names', () => {
    expect(tests(readSourceSweeps(new Set()))).toContain(named);
    expect(tests(readSourceSweeps(new Set([named])))).not.toContain(named);
  });
});
