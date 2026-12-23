import { join } from 'node:path';
import { REPO_ROOT } from '../repoRoot.mjs';
import { isTestFile, isTestSuite, readImporters } from '../sourceTree.mjs';

const CODE_FOLDERS = ['packages', 'apps', 'scripts'];

const TREE_READ = new RegExp(
  [
    "'ls-files'",
    '\\breaddirSync\\(',
    '\\bimport\\.meta\\.glob\\(',
    '\\bwalkImportClosure\\(',
    '\\.(?:getAllTypeNames|getRules|removedKeysByType|typesWithRegistrations)\\(',
    '\\bresourceSliceRegistry\\.all\\(',
    '\\b(?:handRowKeys|registeredTypes)\\(',
  ].join('|')
);

/** A folder the test makes itself is no source tree. */
const READS_OWN_SCRATCH_FOLDER = /\bmkdtempSync\(/;

/** A test that names a path outside its own package reads code there too. */
const READS_REPOSITORY = /\b(?:repoRoot|REPO_ROOT)\b|textscene-[\w-]+\/src|'ls-files'/;

// Any other script or production module that reads a folder is the subject of its tests.
const SHARED_READERS = /^(?:packages\/textscene-dev-kit\/src\/|scripts\/sourceTree\.mjs$)/;

// It looks up the one rule its caller names, and nearly every test of a slice calls it.
const TEST_KIT = /\/linter\/testing\/testkit\.ts$/;

const holdsHelpers = (path) =>
  !isTestSuite(path) && !TEST_KIT.test(path) && (isTestFile(path) || SHARED_READERS.test(path));

const importedNames = (text) =>
  [...text.matchAll(/^import [^{;]*\{([^}]*)\}/gm)].flatMap(([, names]) => names.match(/\w+/g) ?? []);

/** The functions at the top level of a module that Prettier formats: each starts in the first column. */
const topLevelFunctions = (text) =>
  text.split(/\n(?=[a-z/])/).flatMap((body) => {
    const [, exported, name] = /^(export )?(?:async )?(?:function|const) (\w+)/.exec(body) ?? [];
    if (name === undefined) return [];
    return [{ name, body, isExported: exported !== undefined, calls: body.match(/\w+(?=\()/g) ?? [] }];
  });

/** The exported functions of the modules `texts` that read a tree, themselves or through each other. */
function sweepHelpers(texts) {
  const helpers = new Set();
  let rest = texts.flatMap((text) => {
    const imports = new Set(importedNames(text));
    const readersBeside = new Set();
    return topLevelFunctions(text).map((fn) => ({ ...fn, imports, readersBeside }));
  });
  const reads = ({ body, calls, imports, readersBeside }) =>
    TREE_READ.test(body) ||
    calls.some((name) => readersBeside.has(name) || (imports.has(name) && helpers.has(name)));
  let readers;
  do {
    readers = rest.filter(reads);
    rest = rest.filter((fn) => !readers.includes(fn));
    for (const { name, isExported, readersBeside } of readers) {
      readersBeside.add(name);
      if (isExported) helpers.add(name);
    }
  } while (readers.length > 0);
  return helpers;
}

/** The folder whose code a sweep at `path` reads: its package, `scripts`, or `''` for the repository. */
function folderRead(path, text) {
  if (READS_REPOSITORY.test(text)) return '';
  const [root, name] = path.split('/');
  return root === 'scripts' ? 'scripts/' : `${root}/${name}/`;
}

/** The sweeps among `sources`, path to text, as rows of the shape of `TREE_SCANS`. */
export function sourceSweeps(sources) {
  const helpers = sweepHelpers(sources.flatMap(([path, text]) => (holdsHelpers(path) ? [text] : [])));
  const isSweep = (text) =>
    !READS_OWN_SCRATCH_FOLDER.test(text) &&
    (TREE_READ.test(text) || importedNames(text).some((name) => helpers.has(name)));
  const testsByFolder = new Map();
  for (const [path, text] of sources) {
    if (!isTestSuite(path) || !isSweep(text)) continue;
    const folder = folderRead(path, text);
    testsByFolder.set(folder, [...(testsByFolder.get(folder) ?? []), path]);
  }
  return [...testsByFolder].map(([folder, tests]) => ({ reads: codeUnder(folder), readsTests: true, tests }));
}

const codeUnder = (folder) =>
  new RegExp(`^(?=${folder})(?:${CODE_FOLDERS.join('|')})/.*\\.(?:tsx?|[cm]?js)$`);

/** The sweeps on disk, without the tests `named` that a hand-written row picks. */
export function readSourceSweeps(named) {
  const sources = readImporters(
    REPO_ROOT,
    CODE_FOLDERS.map((folder) => join(REPO_ROOT, folder))
  );
  return sourceSweeps([...sources].filter(([path]) => !named.has(path)));
}
