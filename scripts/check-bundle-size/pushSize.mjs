#!/usr/bin/env node
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { mergeBaseWithMain } from '../githooks/changes.mjs';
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
  const line = `${MEASURED}: ${bytes(size)} B gzipped, ${change}, ${bytes(budget - size)} B under the budget of ${bytes(budget)} B.`;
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
    // The size check has passed by now: the comparison only informs, so a push never waits on GitHub.
    return null;
  }
}

function run(command, env = process.env) {
  return spawnSync(command[0], command.slice(1), { stdio: 'inherit', env }).status ?? 1;
}

function main() {
  const { values } = parseArgs({ options: { base: { type: 'string' } } });
  const base = values.base ?? mergeBaseWithMain('HEAD');
  const dir = mkdtempSync(join(tmpdir(), 'bundle-size-'));
  try {
    const built = run(['pnpm', '--filter', 'textscene-inspector', 'build']);
    if (built !== 0) return built;
    const headFile = join(dir, 'head.json');
    const checked = run(['node', 'scripts/check-bundle-size.mjs', '--enforce'], {
      ...process.env,
      BUNDLE_SIZES_FILE: headFile,
    });
    const head = JSON.parse(readFileSync(headFile, 'utf8'));
    const measured = base === undefined ? null : baseMeasure(base, join(dir, 'base'));
    console.log(['', ...sizeReport(head, measured)].join('\n'));
    return checked;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main();
}
