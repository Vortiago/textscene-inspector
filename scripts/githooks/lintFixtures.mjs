import { join, relative, resolve, sep } from 'node:path';
import { expandTscnPaths, printFileResult, runLint } from '../../apps/textscene-linter/src/lint.ts';
import { createDiskResRoots } from '../../packages/textscene-core/src/resources/diskProject.ts';
import { REPO_ROOT } from '../repoRoot.mjs';
import { checkFixtureTransforms } from '../visual/fixtureTransforms.mjs';
import { isNegativeFixture } from './negativeFixtures.mjs';

export async function lintFixtures(paths, repoRoot = REPO_ROOT, report = printFileResult) {
  if (!paths.length) throw new Error('Pass one or more .tscn or .tres paths');
  const files = expandTscnPaths(paths).filter((path) => !isNegativeFixture(path));
  const scenes = join(repoRoot, 'scenes');
  const authored = files
    .map((file) => resolve(file))
    .filter(
      (file) => file.startsWith(join(scenes, 'fixtures') + sep) && file.toLowerCase().endsWith('.tscn')
    );
  checkFixtureTransforms(
    authored.map((file) => ({ file: relative(scenes, file) })),
    undefined,
    { repoRoot, authoring: true }
  );
  return (await runLint(files, false, createDiskResRoots(repoRoot), report)).exitCode;
}
