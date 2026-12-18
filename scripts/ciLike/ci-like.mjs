#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import process from 'node:process';
import { ciLikeRun } from './ciLikeRun.mjs';

const USAGE = `pnpm ci-like <gate command>...
  Runs a visual or E2E gate as CI does: on one core (taskset -c 0), without the container's fast
  SwiftShader. Every gate's Chromium already launches with --disable-gpu, as CI's does.
  Example: pnpm ci-like pnpm test:visual --scene unit-box-mesh`;

let run;
try {
  run = ciLikeRun(process.argv.slice(2), process.env);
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
