import { describe, expect, it } from 'vitest';
import { documentNames, documentTests, readDocumentTests } from './documentTests.mjs';

const TRACKED = [
  'GLOSSARY.md',
  'docs/adr/0001-a.md',
  'docs/adr/0002-b.md',
  'packages/core/src/index.ts',
  'packages/core/src/nodes/line2d/comparison.md',
];
const NAMES = documentNames(TRACKED);

/** The document tests of a tree that holds `sources`, path to text. */
const testsOf = (sources) => documentTests(new Map(Object.entries(sources)), NAMES);

describe('documentNames', () => {
  it('names each document and each folder that holds documents alone', () => {
    expect([...NAMES].sort()).toEqual([
      'GLOSSARY.md',
      'docs',
      'docs/adr',
      'docs/adr/0001-a.md',
      'docs/adr/0002-b.md',
      'packages/core/src/nodes',
      'packages/core/src/nodes/line2d',
      'packages/core/src/nodes/line2d/comparison.md',
    ]);
  });
});

describe('documentTests', () => {
  it.each([
    ['a path', "read('GLOSSARY.md')"],
    ['a path from its own folder', "new URL('../../docs/adr/0001-a.md', import.meta.url)"],
    ['a folder', "readdirSync(join(ROOT, 'docs/adr'))"],
    ['a folder with a slash at its end', 'list("docs/adr/")'],
    ['a path in a template', '`${ROOT}/docs/adr/${name}`'],
  ])('picks a test that names %s', (_, source) => {
    expect(testsOf({ 'scripts/a.test.mjs': source })).toEqual(['scripts/a.test.mjs']);
  });

  it.each([
    ['a folder that holds code too', "walk('packages/core/src')"],
    ['a file that is no document', "read('packages/core/src/index.ts')"],
    ['a document inside a longer name', "read('OLD-GLOSSARY.md')"],
  ])('leaves out a test that names %s', (_, source) => {
    expect(testsOf({ 'scripts/a.test.mjs': source })).toEqual([]);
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

  it('picks a test that runs a module with the name in a process of its own', () => {
    expect(
      testsOf({
        'scripts/build.mjs': "read('GLOSSARY.md');",
        'scripts/build.test.mjs': "spawnSync('node', [new URL('./build.mjs', import.meta.url).pathname]);",
      })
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
