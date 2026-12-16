#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { mergeBaseWithMain, treeHolds } from '../githooks/changes.mjs';
import { isBundleInput } from './bundleInputs.mjs';
import { runChecks } from '../githooks/runChecks.mjs';
import { readGitHub } from '../readGitHub.mjs';

const MEASURED = 'webview';
const SHORT_SHA_LENGTH = 12;
const GROWTH_NOTE = 'A push that adds bytes says in its pull request what it tried to remove them.';

const bytes = (n) => n.toLocaleString('en-US');
const signed = (n) => (n > 0 ? `+${bytes(n)}` : bytes(n));

/** `base` is null where no run of `bundle-size-base.yml` measured the base commit. */
export function sizeReport(head, base) {
  const size = head.sizes[MEASURED];
  const budget = head.budgets[MEASURED];
  const baseSize = base?.sizes[MEASURED];
  const change =
    baseSize === undefined
      ? 'no measure of the base found'
      : `${signed(size - baseSize)} B against ${base.sha.slice(0, SHORT_SHA_LENGTH)}`;
  const headroom = size > budget ? `${bytes(size - budget)} B over` : `${bytes(budget - size)} B under`;
  const line = `${MEASURED}: ${bytes(size)} B gzipped, ${change}, ${headroom} the budget of ${bytes(budget)} B.`;
  return baseSize !== undefined && size > baseSize ? [line, GROWTH_NOTE] : [line];
}

/** The measures CI recorded for `sha`, or null where no run did or `gh` cannot reach GitHub. */
function baseMeasure(sha, dir) {
  try {
    const runs = readGitHub(
      '-X',
      'GET',
      'repos/{owner}/{repo}/actions/workflows/bundle-size-base.yml/runs',
      '-f',
      `head_sha=${sha}`,
      '-f',
      'status=completed',
      '--jq',
      '.workflow_runs[].id'
    );
    const [id] = runs.split('\n').filter(Boolean);
    if (!id) return null;
    execFileSync('gh', ['run', 'download', id, '--name', 'bundle-sizes', '--dir', dir], { stdio: 'ignore' });
    return { sha, ...JSON.parse(readFileSync(join(dir, 'sizes.json'), 'utf8')) };
  } catch {
    // The comparison only informs, so no answer from GitHub fails or holds the push.
    return null;
  }
}

function main() {
  const { values } = parseArgs({ options: { base: { type: 'string' }, head: { type: 'string' } } });
  // The build reads the working tree, so it measures a pushed head only where the tree holds it.
  if (values.head !== undefined && !treeHolds(values.head, isBundleInput)) {
    console.log(`check:bundle-size:push: the working tree does not hold ${values.head}, so CI measures it.`);
    return 0;
  }
  // Main's commit, not the branch's old tip: `bundle-size-base.yml` measures only a branch PRs target.
  const base = values.base ?? mergeBaseWithMain(values.head ?? 'HEAD');
  const dir = mkdtempSync(join(tmpdir(), 'bundle-size-'));
  const headFile = join(dir, 'head.json');
  process.env.BUNDLE_SIZES_FILE = headFile;
  try {
    const status = runChecks('check:bundle-size:push', [
      ['pnpm', '--filter', 'textscene-inspector', 'build'],
      ['node', 'scripts/check-bundle-size.mjs', '--enforce'],
    ]);
    // A failed build measured nothing; an over-budget webview still has its size to report.
    if (!existsSync(headFile)) return status;
    const head = JSON.parse(readFileSync(headFile, 'utf8'));
    const measured = base === undefined ? null : baseMeasure(base, join(dir, 'base'));
    console.log(['', ...sizeReport(head, measured)].join('\n'));
    return status;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main();
}
