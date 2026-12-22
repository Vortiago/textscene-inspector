#!/usr/bin/env node
import process from 'node:process';
import { text } from 'node:stream/consumers';
import { pathToFileURL } from 'node:url';
import { isDocument } from './docScope.mjs';
import { reachesGodotTests } from './godotRefScope.mjs';
import { isSweepInput } from './materialScope.mjs';
import { rendersGoldens } from './visualScope.mjs';

export const EVERY_JOB = { visual: true, 'godot-ref': true, 'docs-only': false, 'material-sweep': true };

/**
 * The outputs of the `changes` job of `ci.yml`, which decide the jobs that run.
 *
 * @param {string} event - the name of the GitHub event.
 * @param {string[]} changedPaths - the paths the change touches.
 */
export function changeScope(event, changedPaths) {
  // A diff that came back empty is more likely a broken checkout than a change to nothing.
  if (event === 'workflow_dispatch' || changedPaths.length === 0) return EVERY_JOB;
  const materialSweep = changedPaths.some(isSweepInput);
  // GitHub Pages deploys a commit of main once it passed, so a push skips the sweep alone.
  if (event !== 'pull_request') return { ...EVERY_JOB, 'material-sweep': materialSweep };
  return {
    visual: changedPaths.some(rendersGoldens),
    'godot-ref': changedPaths.some(reachesGodotTests),
    'docs-only': changedPaths.every(isDocument),
    'material-sweep': materialSweep,
  };
}

/** Reads `git diff --name-only` on stdin and prints one `name=true|false` line for each output. */
async function main() {
  const changedPaths = (await text(process.stdin)).split('\n').filter(Boolean);
  const outputs = Object.entries(changeScope(process.env.EVENT ?? '', changedPaths));
  const lines = outputs.map(([name, value]) => `${name}=${value}`);
  console.error(`[changeScope] ${changedPaths.length} changed file(s): ${lines.join(', ')}`);
  console.log(lines.join('\n'));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
