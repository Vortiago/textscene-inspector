#!/usr/bin/env node
import { posix } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { trackedFiles } from '../githooks/changes.mjs';
import { runChecks } from '../githooks/runChecks.mjs';
import { relativeSpecifiers } from '../godot-ref/engineTestInputs.mjs';
import { REPO_ROOT } from '../repoRoot.mjs';
import { isTestSuite, readImporters } from '../sourceTree.mjs';
import { resolveTreePath } from '../testOnlyExports.mjs';
import { isDocument } from './docScope.mjs';

/** A path in a string or a template, without the `../` or the expression in front of it. */
const PATH_LITERAL = /['"`}](?:\.{0,2}\/)*([\w.-]+(?:\/[\w.-]+)*)\/?(?=['"`$])/g;

/** The file a module names by its URL, as a test does to run a script in a process of its own. */
const FILE_URL = /\bnew URL\(\s*['"](\.{1,2}\/[^'"]+)['"]/g;

/** Each folder above `path`, from the nearest. */
function foldersOf(path) {
  const folders = [];
  for (let folder = posix.dirname(path); folder !== '.'; folder = posix.dirname(folder)) folders.push(folder);
  return folders;
}

/** The documents among the `tracked` paths, and the folders that hold documents alone. */
export function documentNames(tracked) {
  const foldersWithCode = new Set(tracked.filter((path) => !isDocument(path)).flatMap(foldersOf));
  const documents = tracked.filter(isDocument);
  const folders = documents.flatMap(foldersOf).filter((folder) => !foldersWithCode.has(folder));
  return new Set([...documents, ...folders]);
}

/** The relative paths of the files `source` imports or names by URL. */
function referencesIn(source) {
  return [...relativeSpecifiers(source), ...[...source.matchAll(FILE_URL)].map(([, path]) => path)];
}

/** The modules of `sources` that import or run each module, by the path of that module. */
function importersIn(sources) {
  const importers = new Map();
  for (const [path, source] of sources) {
    for (const specifier of referencesIn(source)) {
      const imported = resolveTreePath(sources, posix.join(posix.dirname(path), specifier));
      if (imported !== undefined) importers.set(imported, [...(importers.get(imported) ?? []), path]);
    }
  }
  return importers;
}

/**
 * The tests that reach the name of a document. A name in a comment counts: a missed test costs more.
 *
 * @param {Map<string, string>} sources - the text of each code file, by its path.
 * @param {Set<string>} names - what `documentNames` gives for the tree.
 */
export function documentTests(sources, names) {
  const namesDocument = (source) => [...source.matchAll(PATH_LITERAL)].some(([, path]) => names.has(path));
  const readers = new Set([...sources.keys()].filter((path) => namesDocument(sources.get(path))));
  const importers = importersIn(sources);
  // A set visits what a pass over it adds, so this walks up to every importer once.
  for (const reader of readers) for (const importer of importers.get(reader) ?? []) readers.add(importer);
  return [...readers].filter(isTestSuite).sort();
}

/** The document tests of the working tree. */
export function readDocumentTests() {
  return documentTests(readImporters(REPO_ROOT, [REPO_ROOT]), documentNames(trackedFiles()));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const tests = ['pnpm', 'exec', 'vitest', 'run', ...readDocumentTests()];
  process.exitCode = runChecks('test:documents', [tests]);
}
