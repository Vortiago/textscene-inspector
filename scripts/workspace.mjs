/**
 * The packages of the pnpm workspace, found on disk the way the globs in `pnpm-workspace.yaml`
 * find them.
 */

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { REPO_ROOT } from './repoRoot.mjs';

/** The folders that the globs of `pnpm-workspace.yaml` name. */
const WORKSPACE_FOLDERS = ['packages', 'apps', 'examples'];

/**
 * Every directory one level under a workspace folder that holds a `package.json`, as an absolute
 * path.
 *
 * @canonical The workspace packages in a script
 */
export function workspacePackages() {
  return WORKSPACE_FOLDERS.flatMap((folder) =>
    readdirSync(join(REPO_ROOT, folder), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => join(REPO_ROOT, folder, entry.name))
      .filter((dir) => existsSync(join(dir, 'package.json')))
  );
}

/** Each workspace package by name, with its folder from the repo root and the names it depends on. */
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

/** @canonical The folders of a workspace package and of each one it bundles, directly or through another */
export function bundledPackageDirs(root, packages = readWorkspace()) {
  if (!packages.has(root)) throw new Error(`expected the name of a workspace package, got ${root}`);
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
