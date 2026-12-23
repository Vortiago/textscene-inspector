import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import process from 'node:process';
import { REPO_ROOT } from '../repoRoot.mjs';
import { resultOfFile, vitestRuns } from './namedTests.mjs';

/** Started with node, since a shell of Windows would read the bars of a name pattern as pipes. */
const VITEST = join(REPO_ROOT, 'node_modules/vitest/vitest.mjs');

/** A failed case prints its whole diff, and past this many bytes node stops vitest: its default is 1 MB. */
const MAX_ERROR_BYTES = 64 * 1024 * 1024;

const NO_RESULTS = JSON.stringify({ testResults: [] });

function runVitest({ path, options }, root) {
  const directory = mkdtempSync(join(tmpdir(), 'pr-state-'));
  try {
    const report = join(directory, 'vitest.json');
    // The JSON reporter alone hides why a setup failed. The default one writes it on stderr.
    const reporters = ['--no-color', '--reporter=default', '--reporter=json', `--outputFile.json=${report}`];
    const { status, signal, error, stderr } = spawnSync(
      process.execPath,
      [VITEST, 'run', ...reporters, ...options, path],
      { cwd: root, encoding: 'utf8', stdio: ['ignore', 'ignore', 'pipe'], maxBuffer: MAX_ERROR_BYTES }
    );
    const json = existsSync(report) ? readFileSync(report, 'utf8') : NO_RESULTS;
    const { passedCases, fault } = resultOfFile({ json, words: stderr, path, root });
    if (status === 0 || fault) return { path, passedCases, fault };
    const reason = error ?? (signal ? `stopped by ${signal}` : stderr);
    return { path, passedCases, fault: `vitest failed on ${path}: ${reason}` };
  } finally {
    rmSync(directory, { recursive: true });
  }
}

/**
 * The passed cases of the named files, read from vitest: a title in the source proves no pass.
 *
 * @returns {Pick<import('./tableFaults.mjs').Facts, 'passedCases' | 'testFaults'>}
 */
export function runNamedTests(references, root) {
  const present = references.filter(({ path }) => existsSync(resolve(root, path)));
  const results = vitestRuns(present).map((run) => runVitest(run, root));
  return {
    passedCases: new Map(results.map(({ path, passedCases }) => [path, passedCases])),
    testFaults: results.flatMap(({ fault }) => fault ?? []),
  };
}
