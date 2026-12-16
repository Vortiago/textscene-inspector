import { posix } from 'node:path';
import { parseModule, resolveExport, resolveTreePath } from '../testOnlyExports.mjs';

/** `files` maps each production file to its text, and `entries` a package specifier to its entry file. */
export function importerFolders(files, entries) {
  const resolve = (fromPath, specifier) =>
    specifier.startsWith('.')
      ? resolveTreePath(files, posix.normalize(posix.join(posix.dirname(fromPath), specifier)))
      : entries.get(specifier);
  const modules = new Map([...files].map(([path, text]) => [path, parseModule(path, text, resolve)]));
  const folders = new Map();
  for (const [path, { uses }] of modules) {
    for (const [file, name] of uses) {
      for (const [owner, own] of resolveExport(modules, file, name)) {
        const id = `${owner}#${own}`;
        if (owner !== path) folders.set(id, (folders.get(id) ?? new Set()).add(posix.dirname(path)));
      }
    }
  }
  return (path, name) => folders.get(`${path}#${name}`) ?? new Set();
}
