#!/usr/bin/env node
import { createHash } from 'node:crypto';
import process from 'node:process';
import { text } from 'node:stream/consumers';
import { pathToFileURL } from 'node:url';
import { isDocument } from './docScope.mjs';
import { rendersGoldens } from './visualScope.mjs';

/** SHA-256 in hex of the `git ls-tree -r` lines, `<mode> <type> <object>\t<path>`, whose path `isInput`. */
function keyOf(lines, isInput) {
  const inputs = lines.filter((line) => isInput(line.slice(line.indexOf('\t') + 1)));
  return createHash('sha256').update(inputs.join('\n')).digest('hex');
}

/**
 * A name for each set of files CI passes as a whole. Trees with one key hold the same files of the set.
 *
 * @param {string} treeListing - the output of `git ls-tree -r`.
 */
export function passKeys(treeListing) {
  const lines = treeListing.split('\n').filter(Boolean);
  if (lines.length === 0) throw new Error('expected the listing of a git tree, got nothing');
  return {
    'visual-key': keyOf(lines, rendersGoldens),
    'code-key': keyOf(lines, (path) => !isDocument(path)),
  };
}

/** Reads `git ls-tree -r` on stdin and prints one `name=<hash>` line for each key. */
async function main() {
  for (const [name, key] of Object.entries(passKeys(await text(process.stdin))))
    console.log(`${name}=${key}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
