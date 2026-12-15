#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parse } from 'yaml';
import { REPO_ROOT } from '../repoRoot.mjs';

const LOCKFILE_PATH = join(REPO_ROOT, 'pnpm-lock.yaml');
const WORKSPACE_PATH = join(REPO_ROOT, 'pnpm-workspace.yaml');

/**
 * @param {string} lockfileText - the full text of `pnpm-lock.yaml`.
 * @returns {string[]} the ids of the `packages:` entries that set `hasInstallScript: true`, as
 *   pnpm writes them: `brotli@2.1.0`, `@textscene/renderer@0.2.0`.
 */
export function depEntriesWithInstallScripts(lockfileText) {
  const lockfile = parse(lockfileText) ?? {};
  return Object.entries(lockfile.packages ?? {})
    .filter(([, entry]) => entry?.hasInstallScript === true)
    .map(([id]) => id);
}

/**
 * @param {string} workspaceText - the full text of `pnpm-workspace.yaml`.
 * @returns {string[]} the package names that `allowBuilds` sets to true.
 * @throws {Error} when `allowBuilds` is absent, is not a map, or holds a value other than a
 *   boolean, or when `dangerouslyAllowAllBuilds` is set. Each of these lets a script run unlisted.
 */
export function allowedBuildPackages(workspaceText) {
  const workspace = parse(workspaceText) ?? {};
  if (workspace.dangerouslyAllowAllBuilds) {
    throw new Error('expected no dangerouslyAllowAllBuilds in pnpm-workspace.yaml, got it set');
  }
  const decisions = workspace.allowBuilds;
  if (decisions === null || typeof decisions !== 'object' || Array.isArray(decisions)) {
    throw new Error(`expected a map of names to booleans in allowBuilds, got ${JSON.stringify(decisions)}`);
  }
  for (const [name, isAllowed] of Object.entries(decisions)) {
    if (typeof isAllowed !== 'boolean') {
      throw new Error(`expected true or false for ${name} in allowBuilds, got ${JSON.stringify(isAllowed)}`);
    }
  }
  return Object.keys(decisions).filter((name) => decisions[name]);
}

/**
 * @param {string[]} entryIds - the return of `depEntriesWithInstallScripts`.
 * @param {string[]} allowlist - the return of `allowedBuildPackages`.
 * @returns {string[]} the ids whose package would run a script the root does not allow.
 */
export function entriesOutsideAllowlist(entryIds, allowlist) {
  const allowed = new Set(allowlist);
  return entryIds.filter((id) => !allowed.has(packageNameOf(id)));
}

/**
 * The package name an entry id carries: `@textscene/renderer@0.2.0` → `@textscene/renderer`. An
 * id the split cannot read, a git or a tarball dependency, never matches the allowlist, so it
 * fails closed.
 */
export function packageNameOf(entryId) {
  const parenthesis = entryId.indexOf('(');
  const withoutPeerSuffix = parenthesis === -1 ? entryId : entryId.slice(0, parenthesis);
  const versionSeparator = withoutPeerSuffix.lastIndexOf('@');
  return versionSeparator > 0 ? withoutPeerSuffix.slice(0, versionSeparator) : withoutPeerSuffix;
}

function main() {
  try {
    const entries = depEntriesWithInstallScripts(readFileSync(LOCKFILE_PATH, 'utf8'));
    const allowlist = allowedBuildPackages(readFileSync(WORKSPACE_PATH, 'utf8'));
    const offenders = entriesOutsideAllowlist(entries, allowlist);
    for (const id of entries) {
      if (!offenders.includes(id)) {
        console.error(`[checkDepScripts] allowlisted, pnpm runs its script: ${id}`);
      }
    }
    if (offenders.length === 0) {
      console.error('[checkDepScripts] 0 packages with install scripts outside the allowlist');
      return;
    }
    for (const id of offenders) {
      console.error(`[checkDepScripts] ${id} declares an install script, not allowed in allowBuilds`);
    }
    process.exitCode = 1;
  } catch (e) {
    console.error(`[checkDepScripts] ${e.message}`);
    process.exitCode = 1;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main();
