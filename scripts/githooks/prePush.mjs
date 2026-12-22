#!/usr/bin/env node
/**
 * The pre-push hook: runs the checks `planChecks` picks for the pushed commits. Git writes
 * one line per pushed ref on stdin: `<local ref> <local sha> <remote ref> <remote sha>`.
 * `FULL_VALIDATE=1 git push` runs the full `pnpm validate` instead, tests and packaging included.
 */

import process from 'node:process';
import { text } from 'node:stream/consumers';
import { git, planForFiles } from './changes.mjs';
import { pushedRanges } from './pushedRanges.mjs';
import { runChecks } from './runChecks.mjs';

if (process.env.FULL_VALIDATE === '1') {
  process.exitCode = runChecks('pre-push', [['pnpm', 'validate']]);
} else {
  const plan = planForFiles(pushedRanges(await text(process.stdin), git));
  process.exitCode = runChecks('pre-push', plan, 'pnpm check');
}
