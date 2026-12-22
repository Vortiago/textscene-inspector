#!/usr/bin/env node
import process from 'node:process';
import { text } from 'node:stream/consumers';
import { pathToFileURL } from 'node:url';
import { isDocument } from './docScope.mjs';
import { reachesGodotTests } from './godotRefScope.mjs';
import { isSweepInput } from './materialScope.mjs';
import { rendersGoldens } from './visualScope.mjs';

export const EVERY_JOB = { visual: true, 'godot-ref': true, 'docs-only': false, 'material-sweep': true };
const DOCUMENT_JOBS = { visual: false, 'godot-ref': false, 'docs-only': true, 'material-sweep': false };

/**
 * The outputs of the `changes` job of `ci.yml`, which decide the jobs that run.
 *
 * @param {object} run
 * @param {string} run.event - the name of the GitHub event.
 * @param {string[]} run.changedPaths - the paths the change touches.
 * @param {boolean} run.codePassed - whether a run already passed the same files but the documents.
 */
export function changeScope({ event, changedPaths, codePassed }) {
  // A diff that came back empty is more likely a broken checkout than a change to nothing.
  if (event === 'workflow_dispatch' || changedPaths.length === 0) return EVERY_JOB;
  const materialSweep = changedPaths.some(isSweepInput);
  // Code can pass without the sweep: a push that touches none of its inputs skips it.
  if (codePassed && !materialSweep) return DOCUMENT_JOBS;
  // GitHub Pages deploys each commit of main that passes, so a push skips no code without a pass.
  if (event !== 'pull_request') return { ...EVERY_JOB, 'material-sweep': materialSweep };
  if (changedPaths.every(isDocument)) return DOCUMENT_JOBS;
  return {
    visual: changedPaths.some(rendersGoldens),
    'godot-ref': changedPaths.some(reachesGodotTests),
    'docs-only': false,
    'material-sweep': materialSweep,
  };
}

/** Reads `git diff --name-only` on stdin and prints one `name=true|false` line for each output. */
async function main() {
  const changedPaths = (await text(process.stdin)).split('\n').filter(Boolean);
  const codePassed = process.env.CODE_PASSED === 'true';
  const outputs = Object.entries(changeScope({ event: process.env.EVENT ?? '', changedPaths, codePassed }));
  const lines = outputs.map(([name, value]) => `${name}=${value}`);
  console.error(`[changeScope] ${changedPaths.length} changed file(s): ${lines.join(', ')}`);
  console.log(lines.join('\n'));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
