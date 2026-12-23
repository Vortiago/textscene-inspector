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
      const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
      const { name, dependencies = {}, devDependencies = {} } = manifest;
      return [
        name,
        {
          dir: relative(REPO_ROOT, dir).split(sep).join('/'),
          dependencies: Object.keys(dependencies),
          devDependencies: Object.keys(devDependencies),
        },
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

/** The one workspace package that a manifest names for its tests alone. */
const TEST_KIT = '@textscene/dev-kit';

/**
 * A published manifest names what its bundle holds under `devDependencies`, so npm installs none of it.
 *
 * @canonical The folders whose source a released package ships, its own folder first
 */
export function releasedPackageDirs(dir, packages = readWorkspace()) {
  const [name] = [...packages].find(([, entry]) => entry.dir === dir) ?? [];
  if (!name) throw new Error(`expected the folder of a workspace package, got ${dir}`);
  const bundled = packages
    .get(name)
    .devDependencies.filter((dependency) => packages.has(dependency) && dependency !== TEST_KIT);
  return [...new Set([name, ...bundled].flatMap((shipped) => bundledPackageDirs(shipped, packages)))];
}
