import { relative, sep } from 'node:path';
import { isTestSuite } from '../sourceTree.mjs';

/** `<path of a test file> > <name of a suite or a case>`, as vitest prints it, inside the repository. */
const REFERENCE = /^(`?)((?![-/])[^\s`>]+) > (.+)\1$/;

/** The test a cell names, or null for a cell that names none. */
export function testReference(cell) {
  const [, , path, name] = REFERENCE.exec(cell) ?? [];
  return path && isTestSuite(path) ? { path, name } : null;
}

const isEngineTest = ({ path }) => path.endsWith('.engine.test.mjs');

/** Vitest tests a pattern against the full name of a case, in the form that a table writes it. */
const patternOf = ({ name }) => RegExp.escape(name);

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

/** A file whose import fails holds no case, and its report has a message in their place. */
const hasLoaded = ({ assertionResults, message }) => assertionResults.length > 0 || !message;

/**
 * The full name of each case that passed, by the path from `root` of each file that loaded.
 *
 * @param {string} json - what `vitest run --reporter=json` writes.
 * @returns {Map<string, string[]>}
 */
export function passedCases(json, root) {
  if (json === '') throw new Error('expected the JSON report of a vitest run, got an empty file');
  return new Map(
    JSON.parse(json)
      .testResults.filter(hasLoaded)
      .map(({ name, assertionResults }) => [
        relative(root, name).split(sep).join('/'),
        assertionResults
          .filter(({ status }) => status === 'passed')
          .map(({ ancestorTitles, title }) => [...ancestorTitles, title].join(' > ')),
      ])
  );
}
