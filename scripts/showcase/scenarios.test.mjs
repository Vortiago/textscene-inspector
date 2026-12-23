import { describe, expect, it } from 'vitest';
import { CANVAS_2D_TESTIDS } from '../visual/preview/appContract.mjs';
import { open2DView } from './record/helpers.mjs';
import { scenarios } from './scenarios.mjs';

/** A page where each button takes a click and only the elements of `mountedTestIds` mount. */
function pageMounting(...mountedTestIds) {
  const button = { count: async () => 1, first: () => button, click: async () => {} };
  const waitFor = async (testId) => {
    if (!mountedTestIds.includes(testId)) throw new Error(`${testId} never mounted`);
  };
  return {
    getByRole: () => button,
    getByTestId: (testId) => ({ waitFor: () => waitFor(testId) }),
    waitForSelector: waitFor,
    waitForTimeout: async () => {},
  };
}

const helpers = { open2DView, poster: async () => {}, orbit: async () => {}, selectScene: async () => {} };

describe.each(['dcc-layout', 'ui-hint'])('the %s clip', (name) => {
  it('ends once the 2D view mounts', async () => {
    await expect(
      scenarios[name].run(pageMounting(CANVAS_2D_TESTIDS.stage), helpers)
    ).resolves.toBeUndefined();
  });

  it('fails when the 2D view never mounts', async () => {
    await expect(scenarios[name].run(pageMounting(), helpers)).rejects.toThrow('never mounted');
  });
});
