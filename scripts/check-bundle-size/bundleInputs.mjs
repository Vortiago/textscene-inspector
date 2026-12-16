import { readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { REPO_ROOT } from '../repoRoot.mjs';
import { workspacePackages } from '../workspace.mjs';

/** The package whose build writes the measured webview. */
const WEBVIEW_PACKAGE = 'textscene-inspector';

/** The folders of `root` and of each workspace package it depends on, directly or through another. */
export function bundledPackageDirs(packages, root) {
  const dirs = [];
  const seen = new Set();
  const visit = (name) => {
    const entry = packages.get(name);
    if (!entry || seen.has(name)) return;
    seen.add(name);
    dirs.push(entry.dir);
    for (const dependency of entry.dependencies) visit(dependency);
  };
  visit(root);
  return dirs;
}

function readWorkspace() {
  return new Map(
    workspacePackages().map((dir) => {
      const { name, dependencies = {} } = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
      return [
        name,
        { dir: relative(REPO_ROOT, dir).split(sep).join('/'), dependencies: Object.keys(dependencies) },
      ];
    })
  );
}

/** Written once by the first `isBundleInput` call: a hook run never changes the workspace. */
let sourceRoots;

/**
 * Whether the webview build reads `path`: a source of a package it bundles, other than a document.
 *
 * @canonical Whether the webview build reads a path
 */
export function isBundleInput(path) {
  sourceRoots ??= bundledPackageDirs(readWorkspace(), WEBVIEW_PACKAGE).map((dir) => `${dir}/`);
  if (path.endsWith('.md')) return false;
  return sourceRoots.some((root) => path.startsWith(`${root}src/`) || path === `${root}esbuild.config.mjs`);
}
