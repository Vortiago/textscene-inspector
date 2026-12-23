#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** What no package ships, and only the static checks and the unit tests check. */
const DOCUMENT_PATHS = [
  // The packages ship the notices.
  /^(?!THIRD-PARTY-NOTICES\.md$)[A-Z_-]+\.md$/,
  // `.mode` is a sheet's comparison mode. Any other type could be code.
  /^docs\/.+\.(?:md|mode|png|jpg|gif|mp4|webm)$/,
  // `apps/` is left out: a published app ships its README, and the shader job generates its guide.
  /^(?:\.claude|\.github|githooks|packages|scripts)\/.+\.md$/,
];

/**
 * @param {string[]} changedPaths - repo-relative paths, as `git diff --name-only` prints them.
 * @returns {boolean} false for an empty list too: a diff that came back empty is more likely a
 *   broken checkout than a change to nothing.
 */
export function isDocsOnly(changedPaths) {
  if (changedPaths.length === 0) return false;
  return changedPaths.every((path) => DOCUMENT_PATHS.some((pattern) => pattern.test(path)));
}

/** The paths in `git diff --name-only` output. Blank lines, and so a failed diff, give none. */
export const changedPathsOf = (diffOutput) =>
  diffOutput
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

function main() {
  const changedPaths = changedPathsOf(readFileSync(0, 'utf8'));
  const docsOnly = isDocsOnly(changedPaths);
  console.error(`[docScope] ${changedPaths.length} changed file(s): docs-only=${docsOnly}`);
  console.log(`docs-only=${docsOnly}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main();
