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

/** The cases of `cases` that `name` names: every case of a suite, or one case by its whole name. */
export function casesNamed(name, cases) {
  return cases.filter((fullName) => fullName === name || fullName.startsWith(`${name} > `));
}

const fullNamesOf = (assertions, wanted) =>
  assertions
    .filter(({ status }) => status === wanted)
    .map(({ ancestorTitles, title }) => [...ancestorTitles, title].join(' > '));

/**
 * What a vitest run says of each file: the cases that passed, and a fault for a file that failed.
 *
 * @param {object} run
 * @param {string} run.json - what `vitest run --reporter=json` writes.
 * @param {string} run.words - what the run writes on stderr: the reason of a file whose worker stopped.
 * @param {string} run.root
 * @returns {{ passedCases: Map<string, string[]>, testFaults: string[] }}
 */
export function testResults({ json, words, root }) {
  const files = JSON.parse(json).testResults.map(({ name, ...file }) => ({
    path: relative(root, name).split(sep).join('/'),
    ...file,
  }));
  return {
    passedCases: new Map(
      files.map(({ path, assertionResults }) => [path, fullNamesOf(assertionResults, 'passed')])
    ),
    // A failed import, and a hook that fails after the last case, leave a message and no failed case.
    testFaults: files
      .filter(({ status }) => status === 'failed')
      .map(({ path, assertionResults, message }) => {
        const failed = fullNamesOf(assertionResults, 'failed');
        return `${path} failed: ${failed.join(', ') || message || words}`;
      }),
  };
}
