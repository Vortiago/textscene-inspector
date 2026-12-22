#!/usr/bin/env node
import { createHash } from 'node:crypto';
import process from 'node:process';
import { text } from 'node:stream/consumers';
import { pathToFileURL } from 'node:url';
import { isDocument } from './docScope.mjs';
import { rendersGoldens } from './visualScope.mjs';

/** The `git ls-tree -r` lines, `<mode> <type> <object>\t<path>`, whose path `isInput`. */
const inputsOf = (lines, isInput) => lines.filter((line) => isInput(line.slice(line.indexOf('\t') + 1)));

const sha256Of = (lines) => createHash('sha256').update(lines.join('\n')).digest('hex');

/**
 * A name for each set of files CI passes as a whole. Trees with one key hold the same files of the set.
 *
 * @param {string} treeListing - the output of `git ls-tree -r`.
 * @param {string} baseBranch - the branch whose diff rules jobs out, so each has its own code pass.
 */
export function passKeys(treeListing, baseBranch) {
  const lines = treeListing.split('\n').filter(Boolean);
  if (lines.length === 0) throw new Error('expected the listing of a git tree, got nothing');
  if (!baseBranch) throw new Error('expected the name of the base branch, got nothing');
  // Hashed with the files: a cache key refuses a comma, which a branch name may hold.
  const code = inputsOf(lines, (path) => !isDocument(path));
  return {
    'visual-key': sha256Of(inputsOf(lines, rendersGoldens)),
    'code-key': sha256Of([baseBranch, ...code]),
  };
}

/** Reads `git ls-tree -r` on stdin and prints one `name=<hash>` line for each key. */
async function main() {
  const keys = passKeys(await text(process.stdin), process.env.BASE_BRANCH);
  for (const [name, key] of Object.entries(keys)) console.log(`${name}=${key}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
