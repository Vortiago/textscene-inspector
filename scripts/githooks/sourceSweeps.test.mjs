import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO_ROOT } from '../repoRoot.mjs';
import { isTestSuite, readImporters } from '../sourceTree.mjs';
import { readSourceSweeps, sourceSweeps } from './sourceSweeps.mjs';

const CORE_SWEEP = 'packages/core/src/a.test.ts';

/** The tests that a change to `path` picks among `rows`. */
const pickedBy = (rows, path) => rows.flatMap(({ reads, tests }) => (reads.test(path) ? tests : []));

/** Whether a core test of the text `text` is a sweep beside the modules `support`. */
const isSweep = (text, support = []) =>
  sourceSweeps([...support, [CORE_SWEEP, text]]).some(({ tests }) => tests.includes(CORE_SWEEP));

const importOf = (name) => `import { atLeast, ${name} } from './testing/any.js';`;

describe('a test that reads a tree itself', () => {
  it.each([
    'readdirSync(NODES_DIR)',
    "import.meta.glob('./*.ts')",
    "git('ls-files', 'packages')",
    'walkImportClosure(ENTRY)',
    'nodeRegistry.getAllTypeNames()',
    'ruleRegistry.getRules()',
    'resourceSliceRegistry.all()',
    "registeredTypes('declaring')",
    'handRowKeys()',
  ])('is a sweep through %s', (text) => {
    expect(isSweep(text)).toBe(true);
  });

  it('is no sweep when it lists a folder it made itself (edge case)', () => {
    expect(isSweep("const dir = mkdtempSync('x-'); readdirSync(dir);")).toBe(false);
  });

  it('is no sweep when it reads one file', () => {
    expect(isSweep("readFileSync('a.ts')")).toBe(false);
  });
});

describe('a test that imports a helper', () => {
  const HELPERS = 'packages/core/src/testing/helpers.ts';
  const READS_FOLDER = `
function list(dir) {
  return readdirSync(dir);
}

export const atLeast = (items) => items;

export const slices = () => atLeast(list(NODES_DIR));
`;

  it('is a sweep when the helper reads a folder through a local function', () => {
    expect(isSweep(importOf('slices'), [[HELPERS, READS_FOLDER]])).toBe(true);
  });

  it('is a sweep when the helper reads a folder through another module', () => {
    const labels = `${importOf('slices')}\nexport function labels() {\n  return slices();\n}\n`;
    const support = [
      ['packages/core/src/testing/labels.ts', labels],
      [HELPERS, READS_FOLDER],
    ];
    expect(isSweep(importOf('labels'), support)).toBe(true);
  });

  it('is no sweep when it imports only the exports that read nothing', () => {
    expect(isSweep("import { atLeast } from './testing/helpers.js';", [[HELPERS, READS_FOLDER]])).toBe(false);
  });

  it('is no sweep when it declares its own function of the name of a helper (edge case)', () => {
    expect(isSweep('const slices = () => [];\nslices();', [[HELPERS, READS_FOLDER]])).toBe(false);
  });

  it('is no sweep when the module it imports is production code, the subject of the test', () => {
    expect(isSweep(importOf('slices'), [['packages/core/src/slices.ts', READS_FOLDER]])).toBe(false);
  });
});

describe('the helpers on disk', () => {
  const support = [
    ...readImporters(REPO_ROOT, [
      join(REPO_ROOT, 'packages/textscene-core/src'),
      join(REPO_ROOT, 'packages/textscene-dev-kit/src'),
      join(REPO_ROOT, 'scripts'),
    ]),
  ].filter(([path]) => !isTestSuite(path));

  const readers = support
    .filter(([path]) => /\/testing\/|^packages\/textscene-dev-kit\/|^scripts\/sourceTree\./.test(path))
    .flatMap(([path, text]) =>
      text
        .split(/^export /m)
        .filter((declaration) => /\breaddirSync\(|'ls-files'/.test(declaration))
        .map((declaration) => [/^(?:const|function) (\w+)/.exec(declaration)?.[1], path])
    )
    .filter(([name]) => name !== undefined);

  it.each(readers)('hold %s of %s, which reads a folder', (name) => {
    expect(isSweep(importOf(name), support)).toBe(true);
  });

  it.each([
    'allSourceFiles',
    'collectSlices',
    'declaredArms',
    'everyValidatorLabel',
    'findRegisteringIndexes',
    'findSliceDirs',
    'readImporters',
    'readSourceTree',
    'ruleFiles',
    'staleUngroundable',
    'taggedIntSlots',
    'testBlocksExcept',
  ])('hold %s, which reads a tree through another function', (name) => {
    expect(isSweep(importOf(name), support)).toBe(true);
  });

  it('leave out the assertions of the test kit, which ask for one rule', () => {
    expect(isSweep(importOf('expectNoDiagnostic'), support)).toBe(false);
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
    const rows = sourceSweeps([[CORE_SWEEP, 'readdirSync(repoRoot())']]);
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
  const testsOf = (sweeps) => sweeps.flatMap(({ tests }) => tests);
  const linter = 'packages/textscene-core/src/linter';
  const rows = readSourceSweeps(new Set());
  const SLICE_PARSER = 'packages/textscene-core/src/nodes/3d/camera3d/linterParser.ts';

  it.each([
    'nodeBaseTypes.test.ts',
    'settingsFamilySeam.test.ts',
    'descriptorValidator.handRows.test.ts',
    'handRolledFamilies.conformance.test.ts',
  ])('picks linter/%s, which sweeps every type, for a changed slice', (name) => {
    expect(pickedBy(rows, SLICE_PARSER)).toContain(`${linter}/${name}`);
  });

  it('leaves out a test that a hand-written row names', () => {
    expect(testsOf(rows)).toContain(named);
    expect(testsOf(readSourceSweeps(new Set([named])))).not.toContain(named);
  });
});
