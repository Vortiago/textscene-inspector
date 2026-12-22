#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import process from 'node:process';
import { ciLikeRun, firstAllowedCore } from './ciLikeRun.mjs';

const USAGE = `pnpm ci-like <gate command>...
  Runs a visual or E2E gate as CI does: on one core (taskset -c <first allowed core>), without the container's fast
  SwiftShader or its Chromium wrapper's edits to the launch.
  Example: pnpm ci-like pnpm test:visual --scene unit-box-mesh`;

function ownStatus() {
  try {
    return readFileSync('/proc/self/status', 'utf8');
  } catch {
    // Outside Linux there is no status file, and taskset reports its own absence below.
    return '';
  }
}

let run;
try {
  run = ciLikeRun(process.argv.slice(2), process.env, firstAllowedCore(ownStatus()));
} catch (error) {
  console.error(`ci-like: ${error.message}\n${USAGE}`);
  process.exit(2);
}
const { status, error } = spawnSync(run.command, run.args, { env: run.env, stdio: 'inherit' });
if (error) {
  console.error(`ci-like: ${run.command}: ${error.message}. taskset comes with util-linux on Linux.`);
  process.exit(2);
}
process.exitCode = status ?? 1;
