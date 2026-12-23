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

/** The unit tests leave out the ones that start Godot. */
const configOf = (path) =>
  path.endsWith('.engine.test.mjs') ? ['--config', 'scripts/godot-ref/vitest.config.ts'] : [];

/** Vitest tests a pattern against the full name of a case, in the form that a table writes it. */
const patternOf = ({ name }) => `^${RegExp.escape(name)}(?: > |$)`;

/** One vitest run for each file of `references`: a name pattern holds for every file of its run. */
export function vitestRuns(references) {
  const referencesByPath = Object.groupBy(references, ({ path }) => path);
  return Object.entries(referencesByPath).map(([path, ofFile]) => ({
    path,
    options: ['--testNamePattern', ofFile.map(patternOf).join('|'), ...configOf(path)],
  }));
}

/** The cases of `cases` that `name` names: every case of a suite, or one case by its whole name. */
export function casesNamed(name, cases) {
  return cases.filter((fullName) => fullName === name || fullName.startsWith(`${name} > `));
}

const fullNamesOf = (assertions, wanted) =>
  assertions
    .filter(({ status }) => status === wanted)
    .map(({ ancestorTitles, title }) => [...ancestorTitles, title].join(' > '));

/**
 * What a vitest run says of the file at `path`. A run also holds each file whose path only holds that path.
 *
 * @param {object} run
 * @param {string} run.json - what `vitest run --reporter=json` writes.
 * @param {string} run.words - what the run writes on stderr: the reason of a file whose worker stopped.
 * @param {string} run.path
 * @param {string} run.root
 * @returns {{ passedCases: string[], fault: string | null }} no fault for a file that the run lacks.
 */
export function resultOfFile({ json, words, path, root }) {
  const isAtPath = ({ name }) => relative(root, name).split(sep).join('/') === path;
  const file = JSON.parse(json).testResults.find(isAtPath);
  if (!file) return { passedCases: [], fault: null };
  const { status, assertionResults, message } = file;
  // A failed import, and a hook that fails after the last case, leave a message and no failed case.
  const reason = fullNamesOf(assertionResults, 'failed').join(', ') || message || words;
  return {
    passedCases: fullNamesOf(assertionResults, 'passed'),
    fault: status === 'failed' ? `${path} failed: ${reason}` : null,
  };
}
