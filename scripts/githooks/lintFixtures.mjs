import { join, relative, resolve, sep } from 'node:path';
import { expandTscnPaths, printFileResult, runLint } from '../../apps/textscene-linter/src/lint.ts';
import { createDiskResRoots } from '../../packages/textscene-core/src/resources/diskProject.ts';
import { REPO_ROOT } from '../repoRoot.mjs';
import { checkAuthoredFixtureTransforms } from '../visual/fixtureTransforms.mjs';
import { isNegativeFixture } from './negativeFixtures.mjs';

export async function lintFixtures(paths, repoRoot = REPO_ROOT, report = printFileResult) {
  if (!paths.length) {
    console.error('Expected one or more .tscn or .tres paths, received none.');
    return 1;
  }
  const files = expandTscnPaths(paths).filter((path) => !isNegativeFixture(path));
  const scenes = join(repoRoot, 'scenes');
  const authored = files
    .map((file) => resolve(file))
    .filter(
      (file) => file.startsWith(join(scenes, 'fixtures') + sep) && file.toLowerCase().endsWith('.tscn')
    );
  const errors = checkAuthoredFixtureTransforms(
    authored.map((file) => ({ file: relative(scenes, file) })),
    { repoRoot }
  );
  const { exitCode } = await runLint(files, false, createDiskResRoots(repoRoot), report);
  if (!errors.length) return exitCode;
  console.error(`[visual] Invalid fixture transforms\n${errors.join('\n')}`);
  return 1;
}
