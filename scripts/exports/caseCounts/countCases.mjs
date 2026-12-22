import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizePath } from 'vite';
import { startVitest } from 'vitest/node';
import { countedExportsPlugin } from './countedExportsPlugin.mjs';

const SETUP = fileURLToPath(new URL('countCases.setup.mjs', import.meta.url));

/** What the root config runs once before the tests of every package. */
const GLOBAL_SETUP = [
  '../../build-core-dist/vitestGlobalSetup.mjs',
  '../../generate-fixtures/vitestGlobalSetup.mjs',
].map((file) => fileURLToPath(new URL(file, import.meta.url)));

/** Vite names a module by its path with forward slashes, on Windows too. */
const moduleIdOf = (base, path) => normalizePath(join(base, path));

/**
 * Runs the tests beside the modules of one package, and gives how many cases call each export.
 * @param {string} root - the folder of the package, which holds its Vitest config.
 * @param {{ path: string, names: string[], tests: string[] }[]} modules - paths from `base`.
 * @returns {Promise<{ counts: Map<string, number>, notRun: string[] }>} the cases by `path#name`, and
 *   the test files that ran no case because of an error, or that Vitest did not run.
 */
export async function countCases(root, modules, { base, globalSetup = GLOBAL_SETUP }) {
  if (modules.length === 0) return { counts: new Map(), notRun: [] };
  const byFile = new Map(
    modules.map(({ path, names, tests }) => [
      moduleIdOf(base, path),
      { path, names, tests: new Set(tests.map((test) => moduleIdOf(base, test))) },
    ])
  );
  const testFiles = [...new Set([...byFile.values()].flatMap(({ tests }) => [...tests]))];
  const exitCode = process.exitCode;
  const vitest = await startVitest(
    testFiles,
    // A cached module would hold a counted import, and a later run of the tests would read it.
    { root, watch: false, reporters: [{}], silent: true, fsModuleCache: false },
    { plugins: [countedExportsPlugin(byFile)], test: { setupFiles: [SETUP], globalSetup } }
  );
  // Vitest fails the process for a failed test, which the test gate reports, not this check.
  process.exitCode = exitCode;
  const testModules = vitest.state.getTestModules();
  const [startError] = vitest.state.getUnhandledErrors();
  if (testModules.length === 0 && startError)
    throw new Error(`the tests of ${root} did not start: ${startError.message}`, { cause: startError });
  return { counts: tally(testModules, modules), notRun: testFilesNotRun(testModules, testFiles) };
}

function tally(testModules, modules) {
  const counts = new Map(modules.flatMap(({ path, names }) => names.map((name) => [`${path}#${name}`, 0])));
  for (const testModule of testModules)
    for (const testCase of testModule.children.allTests())
      for (const id of testCase.meta().calledExports ?? []) counts.set(id, counts.get(id) + 1);
  return counts;
}

/** An error in an `afterAll` leaves its cases counted, so only a file that ran no case is here. */
function testFilesNotRun(testModules, testFiles) {
  const ran = testModules.filter(
    (testModule) =>
      ['passed', 'failed', 'skipped'].includes(testModule.state()) &&
      (testModule.errors().length === 0 ||
        [...testModule.children.allTests()].some((testCase) => testCase.meta().calledExports))
  );
  const ranFiles = new Set(ran.map(({ moduleId }) => moduleId));
  return testFiles.filter((file) => !ranFiles.has(file));
}
