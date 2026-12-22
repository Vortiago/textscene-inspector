import { join } from 'node:path';
import { REPO_ROOT } from '../repoRoot.mjs';
import { isTestSuite, readImporters } from '../sourceTree.mjs';

const CODE_FOLDERS = ['packages', 'apps', 'scripts'];

const FOLDER_READS = [
  "'ls-files'",
  '\\breaddirSync\\(',
  '\\bimport\\.meta\\.glob\\(',
  '\\b(?:nodesRoot|srcRoot)\\b',
  '\\b(?:allSourceFiles|collectSlices|filesUnder|findLinterParserDirs|findRegisteringIndexes|findSliceDirs)\\(',
  '\\b(?:readImporters|readSourceTree|ruleFiles|sceneFiles|walkImportClosure|walkSources|workingTreeFiles)\\(',
];

const REGISTRY_READS = [
  '\\.(?:getAllTypeNames|registeredTypes|removedKeysByType|typesWithRegistrations)\\(',
  '\\b(?:declaredArms|everyValidator|everyValidatorLabel|registeredKeys|taggedIntSlots)\\(',
  '\\b(?:formatOnlyAndGrounded|rangeWithoutTiers|staleUngroundable|unclassifiedKeys)\\(',
];

const SWEEP = new RegExp([...FOLDER_READS, ...REGISTRY_READS].join('|'));

/** A folder the test makes itself is no source tree. */
const READS_OWN_SCRATCH_FOLDER = /\bmkdtempSync\(/;

/** A test that names a path outside its own package reads code there too. */
const READS_REPOSITORY = /\b(?:repoRoot|REPO_ROOT)\b|textscene-[\w-]+\/src|'ls-files'/;

/** Whether the text of a test or a helper reads a whole folder of files or lists a whole registry. */
export function readsWholeTree(text) {
  return SWEEP.test(text) && !READS_OWN_SCRATCH_FOLDER.test(text);
}

/** The folder whose code a sweep at `path` reads: its package, `scripts`, or `''` for the repository. */
function folderRead(path, text) {
  if (READS_REPOSITORY.test(text)) return '';
  const [root, name] = path.split('/');
  return root === 'scripts' ? 'scripts/' : `${root}/${name}/`;
}

/** The sweeps among `sources`, path to text, as rows of the shape of `TREE_SCANS`. */
export function sourceSweeps(sources) {
  const testsByFolder = new Map();
  for (const [path, text] of sources) {
    if (!isTestSuite(path) || !readsWholeTree(text)) continue;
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
