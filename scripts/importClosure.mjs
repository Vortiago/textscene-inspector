import { readFileSync, statSync } from 'node:fs';
import { join, posix } from 'node:path';
import { REPO_ROOT } from './repoRoot.mjs';

/** The relative specifiers `src` imports or re-exports, statically or in an `import()`. */
export function relativeSpecifiers(src) {
  return [...src.matchAll(/\b(?:from|import)\s*\(?\s*['"](\.{1,2}\/[^'"]+)['"]/g)].map(
    ([, specifier]) => specifier
  );
}

/** A `.js` specifier can stand for a TypeScript module, and one without an extension for a folder's index. */
function sourceCandidates(path) {
  if (path.endsWith('.js')) return [path, path.replace(/\.js$/, '.ts'), path.replace(/\.js$/, '.tsx')];
  return /\.(?:[cm]?[jt]s|tsx|json)$/.test(path) ? [path] : [`${path}.ts`, `${path}/index.ts`, path];
}

/**
 * `entries` and every module they import relatively, without the specifiers that name no file.
 *
 * @canonical The modules a script's entry points import, as repository paths
 */
export function importClosure(entries, readSource = readRepoFile) {
  const seen = new Set();
  const visit = (specified) => {
    const path = sourceCandidates(specified).find(
      (candidate) => seen.has(candidate) || readSource(candidate) !== undefined
    );
    if (path === undefined || seen.has(path)) return;
    seen.add(path);
    for (const specifier of relativeSpecifiers(readSource(path))) {
      visit(posix.join(posix.dirname(path), specifier));
    }
  };
  entries.forEach(visit);
  return seen;
}

/** The text at a repository path, or undefined where it names no file. */
export function readRepoFile(path) {
  const file = join(REPO_ROOT, path);
  return statSync(file, { throwIfNoEntry: false })?.isFile() ? readFileSync(file, 'utf8') : undefined;
}
