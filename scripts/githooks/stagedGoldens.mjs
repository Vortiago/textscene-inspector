import { git } from './changes.mjs';
import { isNegativeFixture } from './negativeFixtures.mjs';
import { isGoldenInput } from './prePushPlan.mjs';

/** The paths that register a golden or hold its header. */
export function goldenInputs(paths, isNegative) {
  return paths.filter((path) => isGoldenInput(path, isNegative));
}

async function checkStagedGoldens() {
  if (!goldenInputs(git('diff', '--cached', '--name-only').split('\n'), isNegativeFixture).length) return 0;
  // The check reads the disk, so an unstaged edit would stand in for the commit.
  const unstaged = goldenInputs(git('diff', '--name-only').split('\n'), isNegativeFixture);
  if (unstaged.length) {
    console.error(`[visual] Stage or stash these before the golden header check:\n${unstaged.join('\n')}`);
    return 1;
  }
  const { checkGoldenHeaders } = await import('../visual/goldenHeaders.mjs');
  const { GOLDEN_SCENES } = await import('../visual/scenes.mjs');
  checkGoldenHeaders(GOLDEN_SCENES);
  return 0;
}

if (import.meta.main) process.exitCode = await checkStagedGoldens();
