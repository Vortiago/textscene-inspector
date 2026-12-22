import { relative, sep } from 'node:path';
import { isTestSuite } from '../sourceTree.mjs';

/** `<path of a test file> > <name of a suite or a case>`, as vitest prints it. A path starts on no `-`. */
const REFERENCE = /^(`?)([\w.][\w./-]*) > (.+)\1$/;

/** The test a cell names, or null for a cell that names none. */
export function testReference(cell) {
  const [, , path, name] = REFERENCE.exec(cell) ?? [];
  return path && isTestSuite(path) ? { path, name } : null;
}

/** The cases of `cases` that `name` names: every case of a suite, or one case by its whole name. */
export function casesNamed(name, cases) {
  return cases.filter((fullName) => fullName === name || fullName.startsWith(`${name} > `));
}

/**
 * The full name of each case that passed, by the path of its file from `root`.
 *
 * @param {string} json - what `vitest run --reporter=json` writes.
 * @returns {Map<string, string[]>}
 */
export function passedCases(json, root) {
  if (json === '') throw new Error('expected the JSON report of a vitest run, got an empty file');
  return new Map(
    JSON.parse(json).testResults.map(({ name, assertionResults }) => [
      relative(root, name).split(sep).join('/'),
      assertionResults
        .filter(({ status }) => status === 'passed')
        .map(({ ancestorTitles, title }) => [...ancestorTitles, title].join(' > ')),
    ])
  );
}
