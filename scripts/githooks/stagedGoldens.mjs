import { git } from './changes.mjs';
import { isNegativeFixture } from './negativeFixtures.mjs';
import { isGoldenInput } from './prePushPlan.mjs';

/** Whether the staged paths register a golden or hold its header. */
export function stagesGolden(paths, isNegative) {
  return paths.some((path) => isGoldenInput(path, isNegative));
}

if (import.meta.main && stagesGolden(git('diff', '--cached', '--name-only').split('\n'), isNegativeFixture)) {
  const { checkGoldenHeaders } = await import('../visual/goldenHeaders.mjs');
  const { GOLDEN_SCENES } = await import('../visual/scenes.mjs');
  checkGoldenHeaders(GOLDEN_SCENES);
}
