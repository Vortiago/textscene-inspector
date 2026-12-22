import { describe, expect, it } from 'vitest';
import { documentTests, readDocumentTests, vitestCommand } from './documentTests.mjs';

/** The document tests of a tree that holds `sources`, path to text. */
const testsOf = (sources) => documentTests(new Map(Object.entries(sources)));

describe('documentTests', () => {
  it.each([
    ['a document', "read('GLOSSARY.md')"],
    ['a document from its own folder', "new URL('../../docs/adr/0001-a.md', import.meta.url)"],
    ['a sheet beside the code', "read('packages/core/src/nodes/line2d/comparison.md')"],
    ['a folder of documents', "readdirSync(join(ROOT, 'docs/adr'))"],
    ['a folder with a slash at its end', 'list("docs/adr/")'],
    ['a path in a template', '`${ROOT}/docs/adr/${name}`'],
  ])('picks a test that names %s, in the tree or not', (_, source) => {
    expect(testsOf({ 'scripts/a.test.mjs': source })).toEqual(['scripts/a.test.mjs']);
  });

  it.each([
    ['a folder that holds code too', "walk('packages/core/src')"],
    ['a file that is no document', "read('packages/core/src/index.ts')"],
    ['a folder of the same name inside another', "readdirSync('scenes/docs/adr')"],
  ])('leaves out a test that names %s', (_, source) => {
    expect(testsOf({ 'scripts/a.test.mjs': source })).toEqual([]);
  });

  it('picks a test that names a document beside itself, but not through a module that does', () => {
    expect(
      testsOf({
        'packages/core/src/line2d/sheet.test.ts': "read(join(HERE, 'comparison.md'));",
        'packages/core/src/line2d/solver.ts': '// The rows are in `solver.md`.',
        'packages/core/src/line2d/solver.test.ts': "import { solve } from './solver';",
      })
    ).toEqual(['packages/core/src/line2d/sheet.test.ts']);
  });

  it('picks each test that reaches a module with the name through its imports', () => {
    expect(
      testsOf({
        'scripts/sheets.mjs': "export const ADR = 'docs/adr';",
        'scripts/gallery/build.mjs': "import { ADR } from '../sheets.mjs';",
        'scripts/gallery/build.test.mjs': "import { build } from './build.mjs';",
        'packages/core/src/words.ts': "export const WORDS = 'GLOSSARY.md';",
        'packages/core/src/words.test.ts': "import { WORDS } from './words.js';",
        'scripts/other.test.mjs': "import { other } from './other.mjs';",
      })
    ).toEqual(['packages/core/src/words.test.ts', 'scripts/gallery/build.test.mjs']);
  });

  it.each([
    ['by its URL', "spawnSync('node', [new URL('./build.mjs', import.meta.url).pathname]);"],
    ['beside the test', "execFileSync('node', [join(HERE, 'build.mjs')]);"],
    ['from the root', "execFileSync('node', ['scripts/build.mjs'], { cwd: ROOT });"],
  ])('picks a test that runs a module with the name in a process of its own, named %s', (_, source) => {
    expect(
      testsOf({ 'scripts/build.mjs': "read('GLOSSARY.md');", 'scripts/build.test.mjs': source })
    ).toEqual(['scripts/build.test.mjs']);
  });

  it('ends on two modules that import each other (edge case)', () => {
    expect(
      testsOf({
        'scripts/a.mjs': "import './b.mjs'; read('GLOSSARY.md');",
        'scripts/b.mjs': "import './a.mjs';",
        'scripts/b.test.mjs': "import './b.mjs';",
      })
    ).toEqual(['scripts/b.test.mjs']);
  });
});

describe('vitestCommand', () => {
  it('runs the tests by their paths', () => {
    expect(vitestCommand(['a.test.mjs'])).toEqual(['pnpm', 'exec', 'vitest', 'run', 'a.test.mjs']);
  });

  it('refuses an empty list, for which Vitest would run every test (edge case)', () => {
    expect(() => vitestCommand([])).toThrow('expected a test that reads a document, found none');
  });
});

describe('readDocumentTests', () => {
  it('picks each test that opened a document in a traced run of the whole unit suite', () => {
    expect(readDocumentTests()).toEqual(
      expect.arrayContaining([
        'packages/textscene-core/src/parser/valueDecoderGrammar.contract.test.ts',
        'scripts/adrNumbers.test.mjs',
        'scripts/compare-docs/buildGallery.test.mjs',
        'scripts/compare-docs/collectTargets.test.mjs',
        'scripts/compare-docs/gallery/markdown.test.mjs',
        'scripts/compare-docs/parseSections.test.mjs',
        'scripts/compare-docs/sheets.test.mjs',
        'scripts/godot-source-decoupling.test.mjs',
        'scripts/scope-cuts/documents.test.mjs',
        'scripts/vendor/verktoykasse.test.mjs',
      ])
    );
  });
});
