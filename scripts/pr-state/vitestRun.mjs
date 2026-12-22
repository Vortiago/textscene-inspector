import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import process from 'node:process';
import { REPO_ROOT } from '../repoRoot.mjs';
import { passedCases, vitestRuns } from './namedTests.mjs';

/** Started with node, since a shell of Windows would read the bars of a name pattern as pipes. */
const VITEST = join(REPO_ROOT, 'node_modules/vitest/vitest.mjs');

/** A setup that failed leaves a report of no file. The default reporter gives the cause on stderr. */
function assertEachRan(paths, cases, { error, stderr }) {
  const missing = paths.filter((path) => !cases.has(path));
  if (missing.length > 0) throw new Error(`vitest did not run ${missing.join(', ')}: ${error ?? stderr}`);
}

function runVitest({ options, paths }, root) {
  const directory = mkdtempSync(join(tmpdir(), 'pr-state-'));
  try {
    const results = join(directory, 'vitest.json');
    const reporters = ['--reporter=default', '--reporter=json', `--outputFile.json=${results}`];
    const command = [VITEST, 'run', ...reporters, ...options, ...paths];
    const run = spawnSync(process.execPath, command, { cwd: root, encoding: 'utf8' });
    const cases = existsSync(results) ? passedCases(readFileSync(results, 'utf8'), root) : new Map();
    assertEachRan(paths, cases, run);
    return cases;
  } finally {
    rmSync(directory, { recursive: true });
  }
}

/** The passed cases of the named files, read from vitest: a title in the source proves no pass. */
export function runNamedTests(references, root) {
  const present = references.filter(({ path }) => existsSync(resolve(root, path)));
  return new Map(vitestRuns(present).flatMap((run) => [...runVitest(run, root)]));
}
