import { posix, relative, sep } from 'node:path';
import { isTestSuite } from '../sourceTree.mjs';

/** `<path of a test file> > <name of a suite or a case>`, as vitest prints it, inside the repository. */
const REFERENCE = /^(`?)((?![-/])[^\s`>]+) > (.+)\1$/;

/** Vitest reports a file by its path from the root, and `./` or `..` would name it another way. */
const isPathFromRoot = (path) => posix.normalize(path) === path && !path.startsWith('../');

/** The test a cell names, or null for a cell that names none. */
export function testReference(cell) {
  const [, , path, name] = REFERENCE.exec(cell) ?? [];
  return path && isTestSuite(path) && isPathFromRoot(path) ? { path, name } : null;
}

const isEngineTest = ({ path }) => path.endsWith('.engine.test.mjs');

/** Vitest tests a pattern against the full name of a case, in the form that a table writes it. */
const patternOf = ({ name }) => `^${RegExp.escape(name)}(?: > |$)`;

function runOf(references, options) {
  return {
    options: ['--testNamePattern', references.map(patternOf).join('|'), ...options],
    paths: [...new Set(references.map(({ path }) => path))],
  };
}

/** Each vitest run for `references`: the unit run leaves out the tests that start Godot. */
export function vitestRuns(references) {
  const { engine = [], unit = [] } = Object.groupBy(references, (reference) =>
    isEngineTest(reference) ? 'engine' : 'unit'
  );
  return [
    ...(unit.length > 0 ? [runOf(unit, [])] : []),
    ...(engine.length > 0 ? [runOf(engine, ['--config', 'scripts/godot-ref/vitest.config.ts'])] : []),
  ];
}

const isNamedBy = (name, fullName) => fullName === name || fullName.startsWith(`${name} > `);

/** The cases of `cases` that `name` names: every case of a suite, or one case by its whole name. */
export function casesNamed(name, cases) {
  return cases.filter((fullName) => isNamedBy(name, fullName));
}

const fullNamesOf = (assertions, wanted) =>
  assertions
    .filter(({ status }) => status === wanted)
    .map(({ ancestorTitles, title }) => [...ancestorTitles, title].join(' > '));

/** A failed import, and a hook that fails after the last case, leave a message and no failed case. */
function faultsOf({ path, status, assertionResults, message }, { names, words }) {
  if (status !== 'failed') return [];
  const failed = fullNamesOf(assertionResults, 'failed');
  if (failed.length === 0) return [`${path} failed: ${message || words}`];
  // One pattern holds the names of every file, so a name also runs in the files of the other names.
  const failedByName = failed.filter((fullName) => names.some((name) => isNamedBy(name, fullName)));
  return failedByName.length > 0 ? [`${path} failed: ${failedByName.join(', ')}`] : [];
}

/**
 * What a vitest run says of each file of `references`: its passed cases, and a fault when it failed.
 *
 * @param {object} run
 * @param {string} run.json - what `vitest run --reporter=json` writes.
 * @param {string} run.words - what the run writes on stderr: the reason of a file whose worker stopped.
 * @param {string} run.root
 * @param {{ path: string, name: string }[]} run.references
 * @returns {{ passedCases: Map<string, string[]>, testFaults: string[], hasFailedFile: boolean }}
 */
export function testResults({ json, words, root, references }) {
  const files = JSON.parse(json).testResults.map(({ name, ...file }) => ({
    path: relative(root, name).split(sep).join('/'),
    ...file,
  }));
  const referencesByPath = Map.groupBy(references, ({ path }) => path);
  // Vitest also runs each file whose path only holds the path of a named one.
  const namedFiles = files.filter(({ path }) => referencesByPath.has(path));
  const namesOf = (path) => referencesByPath.get(path).map(({ name }) => name);
  return {
    passedCases: new Map(
      namedFiles.map(({ path, assertionResults }) => [path, fullNamesOf(assertionResults, 'passed')])
    ),
    testFaults: namedFiles.flatMap((file) => faultsOf(file, { names: namesOf(file.path), words })),
    hasFailedFile: files.some(({ status }) => status === 'failed'),
  };
}
