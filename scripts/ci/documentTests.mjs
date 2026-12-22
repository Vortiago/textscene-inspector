#!/usr/bin/env node
import { posix } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { relativeSpecifiers } from '../godot-ref/engineTestInputs.mjs';
import { runChecks } from '../githooks/runChecks.mjs';
import { REPO_ROOT } from '../repoRoot.mjs';
import { isTestSuite, readImporters } from '../sourceTree.mjs';
import { resolveTreePath } from '../testOnlyExports.mjs';
import { isDocument } from './docScope.mjs';

/** A path in a string or a template, without the `../` or the expression in front of it. */
const PATH_LITERAL = /['"`}](?:\.{0,2}\/)*([\w.-]+(?:\/[\w.-]+)*)\/?(?=['"`$])/g;

const MODULE_LITERAL = /['"`]([\w./-]+\.(?:m?[jt]s|tsx))['"`]/g;

/** By its form and not from the tree, so a test that names a deleted document counts too. */
const isDocumentPath = (path) => isDocument(path) || /^docs(?:\/|$)/.test(path);

/** Whether the module at `path` names a document. A test also names one beside it by its bare name. */
function namesDocument(path, source) {
  const beside = (name) => isTestSuite(path) && isDocument(posix.join(posix.dirname(path), name));
  return [...source.matchAll(PATH_LITERAL)].some(([, name]) => isDocumentPath(name) || beside(name));
}

/** The modules of `sources` that the module at `path` imports. A test also runs the modules it names. */
function modulesOf(sources, path) {
  const source = sources.get(path);
  const folder = posix.dirname(path);
  const imported = relativeSpecifiers(source).map((specifier) => posix.join(folder, specifier));
  const named = isTestSuite(path) ? [...source.matchAll(MODULE_LITERAL)].map(([, literal]) => literal) : [];
  const paths = [...imported, ...named.flatMap((literal) => [posix.join(folder, literal), literal])];
  return paths
    .map((candidate) => resolveTreePath(sources, candidate))
    .filter((module) => module !== undefined);
}

/** The modules of `sources` that import or run each module, by the path of that module. */
function usersIn(sources) {
  const users = new Map();
  for (const path of sources.keys()) {
    for (const module of modulesOf(sources, path)) users.set(module, [...(users.get(module) ?? []), path]);
  }
  return users;
}

/**
 * The tests that reach the name of a document. A name in a comment counts: a missed test costs more.
 *
 * @param {Map<string, string>} sources - the text of each code file, by its path.
 */
export function documentTests(sources) {
  const readers = new Set([...sources.keys()].filter((path) => namesDocument(path, sources.get(path))));
  const users = usersIn(sources);
  // A set visits what a pass over it adds, so this walks up to every user once.
  for (const reader of readers) for (const user of users.get(reader) ?? []) readers.add(user);
  return [...readers].filter(isTestSuite).sort();
}

/** The document tests of the working tree. */
export const readDocumentTests = () => documentTests(readImporters(REPO_ROOT, [REPO_ROOT]));

/** The command that runs `tests`. With no path, Vitest would run every test. */
export function vitestCommand(tests) {
  if (tests.length === 0) throw new Error('expected a test that reads a document, found none');
  return ['pnpm', 'exec', 'vitest', 'run', ...tests];
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  process.exitCode = runChecks('test:documents', [vitestCommand(readDocumentTests())]);
}
